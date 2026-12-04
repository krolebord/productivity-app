import { safe } from "@orpc/client";
import { createAgentWarmer, needsTranscriptBackfill } from "@productivity/core/agent/agent-warmer";
import { pendingAskUser } from "@productivity/core/agent/ask-user";
import { skillStarterPrompt } from "@productivity/core/agent/builtin-skills";
import { conversationTurnFilesFromData } from "@productivity/core/agent/conversation-files";
import { formatCost } from "@productivity/core/agent/format";
import {
  type AssistantModelId,
  type AssistantReasoningEffort,
  DEFAULT_ASSISTANT_MODEL,
  displayedReasoningEffort,
  getModelReasoningEfforts,
  modelSupportsSelectableReasoning,
  preferredConversationReasoningEffort,
  resolveAssistantModelId,
} from "@productivity/core/agent/models";
import { PROPOSAL_TOOL_NAME, parseProposal } from "@productivity/core/agent/proposal-edits";
import type { ProposalSnapshot, TransactionProposal } from "@productivity/core/agent/transaction-proposal";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, uploadTotalBytes } from "@productivity/core/agent/uploads";
import { useAskUserFlow } from "@productivity/core/agent/use-ask-user-flow";
import { conversationTitle, summarizeConversationActivity } from "@productivity/core/conversation-list";
import {
  catchUpConversationLastRead,
  setConversationPinned,
  setConversationReasoningEffort,
  useConversationMessageExists,
  useConversations,
  useConversationTail,
} from "@productivity/core/data/conversations";
import { isSubmitLockHolding, type SubmitLock } from "@productivity/core/submit-lock";
import { useDb } from "@productivity/core/user-db/db-context";
import type { ConversationItem, ConversationMessageItem } from "@productivity/core/user-db/migrations";
import { generateId } from "@sqlite-sync/core";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  type FlatListInstance,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  type TextInputInstance,
  View,
  type ViewInstance,
} from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AskUserPanel } from "../../components/assistant/ask-user-panel";
import {
  AttachmentChips,
  ContextUsageRing,
  ModelPicker,
  ReasoningEffortPicker,
} from "../../components/assistant/composer-controls";
import {
  ActivityBadge,
  ConversationList,
  confirmDeleteConversation,
  useDeleteConversation,
} from "../../components/assistant/conversation-list";
import { ProposalChatContext, proposalTargetKey } from "../../components/assistant/proposal-chat-context";
import { ProposalComposerBar } from "../../components/assistant/proposal-composer-bar";
import { SkillStarters } from "../../components/assistant/skill-starters";
import { ToolMessage } from "../../components/assistant/tool-message";
import { Markdown } from "../../components/markdown";
import { ScreenHeader } from "../../components/screen-header";
import { ActionSheet } from "../../components/ui/action-sheet";
import { EmptyState } from "../../components/ui/empty-state";
import { Icon } from "../../components/ui/icon";
import { IconButton } from "../../components/ui/icon-button";
import { Input } from "../../components/ui/input";
import { api } from "../../lib/api";
import {
  appendToAssistantDraft,
  clearAssistantSubmitLock,
  getAssistantChat,
  markAssistantChatLeft,
  setAssistantDraft,
  setAssistantFiles,
  setAssistantSubmitLock,
  takeComposerFocusRequest,
  useAssistantChat,
  useComposerFocusNonce,
} from "../../lib/assistant-chats";
import { type PickedFile, pickDocuments, pickImages, toUploadFile } from "../../lib/assistant-uploads";
import { setPreference, usePreference } from "../../lib/preferences";
import {
  markProposalSent,
  pendingProposalSnapshot,
  setProposalStatus,
  useProposalEntry,
} from "../../lib/proposal-edits";
import { useConnectionBanner } from "../../lib/use-connection-banner";
import { cn } from "../../lib/utils";

// Within this distance of the end, new content keeps the transcript pinned to the bottom.
const STICK_TO_BOTTOM_THRESHOLD = 80;
// Messages read from the transcript's end at first, and how many more each scroll back to the top adds.
const MESSAGE_PAGE_SIZE = 40;

const warmAgent = createAgentWarmer((conversationId) => api.assistant.ensureProjection({ conversationId }));

function rpcErrorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Something went wrong. Try again.";
}

// Switching between the chat and the Chats list swaps the view in place: they're two views of
// one page, so neither may look like a push that back would undo.
const viewEnter = FadeIn.duration(150).reduceMotion(ReduceMotion.System);

/**
 * The assistant: one page in the app's stack that shows either a chat or the Chats list, so
 * back (‹, swipe or Android's) always leaves it. Whatever opens it picks the chat first by
 * setting the `assistantConversationId` preference (see components/assistant-button.tsx).
 */
export default function AssistantScreen() {
  const remembered = usePreference("assistantConversationId");
  const [view, setView] = useState<"chat" | "list">("chat");
  const focusNonce = useComposerFocusNonce();

  // Deleting the open chat leaves none; start a new one rather than reusing a deleted id.
  useEffect(() => {
    if (!remembered) setPreference("assistantConversationId", generateId());
  }, [remembered]);

  // Attaching context from elsewhere ("Ask assistant") brings the chat back into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the nonce is the trigger.
  useEffect(() => setView("chat"), [focusNonce]);

  const open = (id: string) => {
    setPreference("assistantConversationId", id);
    setView("chat");
  };

  if (!remembered) return <View className="flex-1 bg-background" />;

  return (
    <Animated.View key={view} entering={viewEnter} className="flex-1 bg-background">
      {view === "chat" ? (
        <ChatView conversationId={remembered} onShowChats={() => setView("list")} />
      ) : (
        <ChatsView activeId={remembered} onOpen={open} />
      )}
    </Animated.View>
  );
}

function ChatsView({ activeId, onOpen }: { activeId: string; onOpen: (id: string) => void }) {
  const router = useRouter();
  const conversations = useConversations();
  const deleteConversation = useDeleteConversation();
  return (
    <View className="flex-1">
      <ScreenHeader
        title="Chats"
        onBack={router.back}
        actions={
          <IconButton
            icon="edit"
            label="New chat"
            onPress={() => onOpen(generateId())}
            iconClassName="accent-muted-foreground"
          />
        }
      />
      <ConversationList
        conversations={conversations}
        activeId={activeId}
        onOpen={onOpen}
        onNew={() => onOpen(generateId())}
        onDelete={deleteConversation}
      />
    </View>
  );
}

function ChatView({ conversationId, onShowChats }: { conversationId: string; onShowChats: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const conversations = useConversations();
  const deleteConversation = useDeleteConversation();
  const pinDb = useDb();
  const [menuOpen, setMenuOpen] = useState(false);
  const conversation = conversations.find((row) => row.id === conversationId) ?? null;
  const activity = summarizeConversationActivity({ conversations, activeConversationId: conversationId });

  // For the reopen window: when this chat was last on screen.
  useEffect(() => () => markAssistantChatLeft(conversationId), [conversationId]);

  const usage =
    conversation && (conversation.totalCost || conversation.totalTokens)
      ? `${formatCost(conversation.totalCost)} · ${conversation.totalTokens.toLocaleString()} tokens`
      : undefined;

  return (
    // At the root: KeyboardAvoidingView measures its frame relative to its parent, so nesting
    // it under the header would under-count the keyboard overlap. Padding on Android too: the app
    // is edge-to-edge, so adjustResize no longer shrinks the window and the keyboard covers the composer.
    <KeyboardAvoidingView className="flex-1" behavior="padding">
      <View
        className="flex-row items-center gap-1 border-border border-b px-2 pb-2"
        style={{ paddingTop: insets.top + 4 }}
      >
        <IconButton icon="chevron-left" label="Close assistant" onPress={() => router.back()} size={26} />
        <Text numberOfLines={1} className="min-w-0 flex-1 px-1 font-semibold text-base text-foreground">
          {conversationTitle(conversation ?? { title: "" })}
        </Text>
        <View>
          <IconButton icon="list" label="Chats" onPress={onShowChats} iconClassName="accent-muted-foreground" />
          <ActivityBadge activity={activity} />
        </View>
        <IconButton
          icon="edit"
          label="New chat"
          onPress={() => setPreference("assistantConversationId", generateId())}
          iconClassName="accent-muted-foreground"
        />
        {conversation && (
          <IconButton
            icon="more-vertical"
            label="More actions"
            onPress={() => setMenuOpen(true)}
            iconClassName="accent-muted-foreground"
          />
        )}
      </View>
      <Chat key={conversationId} conversationId={conversationId} conversation={conversation} visible={focused} />
      <ActionSheet
        visible={menuOpen}
        title={usage}
        onClose={() => setMenuOpen(false)}
        items={[
          {
            label: conversation?.pinned ? "Unpin conversation" : "Pin conversation",
            icon: "bookmark",
            onPress: () => {
              if (conversation) setConversationPinned(pinDb.db, conversation.id, !conversation.pinned);
            },
          },
          {
            label: "Delete conversation",
            icon: "trash-2",
            destructive: true,
            onPress: () => {
              if (!conversation) return;
              confirmDeleteConversation(conversation, () => {
                deleteConversation(conversation.id);
                onShowChats();
              });
            },
          },
        ]}
      />
    </KeyboardAvoidingView>
  );
}

function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () =>
      setVisible(true),
    );
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () =>
      setVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

function Chat({
  conversationId,
  conversation,
  visible,
}: {
  conversationId: string;
  conversation: ConversationItem | null;
  visible: boolean;
}) {
  const db = useDb();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  // Debounced like the banner, so a quick reconnect doesn't flicker Send.
  const { offline } = useConnectionBanner();
  // Newest first: the transcript is an inverted list, whose first item sits at the bottom.
  const { messages, loadOlder } = useConversationTail(conversationId, MESSAGE_PAGE_SIZE);
  const { draft: input, files, lock: submitLock } = useAssistantChat(conversationId);
  const preferredModel = usePreference("assistantModel");
  const preferredReasoningEffort = usePreference("assistantReasoningEffort");
  const focusNonce = useComposerFocusNonce();
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<FlatListInstance>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const backfillRef = useRef(false);
  const scrollOffsetRef = useRef(0);
  const proposalTargets = useRef(new Map<string, ViewInstance>()).current;

  const lockMessageSynced = useConversationMessageExists(submitLock?.messageId);

  const model = conversation
    ? resolveAssistantModelId(conversation.model)
    : (preferredModel ?? DEFAULT_ASSISTANT_MODEL);
  const reasoningEffort = displayedReasoningEffort(model, conversation, preferredReasoningEffort);
  const isRunning = conversation?.turnStatus === "running";
  const isLockHolding = (lock: SubmitLock | undefined) =>
    isSubmitLockHolding({
      lock,
      conversation,
      hasMessage:
        lock != null &&
        // Asked of the table, not the loaded tail: after a long turn the sent message is no longer in it.
        ((lock.messageId === submitLock?.messageId && lockMessageSynced) ||
          messages.some((message) => message.id === lock.messageId)),
    });
  const lockHolding = isLockHolding(submitLock);
  const isWorking = lockHolding || isRunning;
  const canStop = isRunning || (lockHolding && conversation !== null);
  const locked = conversation !== null || submitLock != null;
  const effortLocked = conversation === null && submitLock != null;
  const turnError = conversation?.turnStatus === "error" ? conversation.turnError : "";

  // Newest first, like `messages`: the latest proposal call and where it sits in the transcript.
  const proposalIndex = messages.findIndex(
    (message) => message.kind === "tool" && message.toolName === PROPOSAL_TOOL_NAME && message.toolState === "done",
  );
  const proposalData = proposalIndex >= 0 ? messages[proposalIndex].data : null;
  const proposal = useMemo(() => (proposalData ? parseProposal(proposalData) : null), [proposalData]);
  const pendingQuestion = useMemo(() => pendingAskUser([...messages].reverse()), [messages]);
  const proposalOpen = useProposalEntry(proposal?.proposalId ?? "").status === "open" && proposal !== null;

  // From the Import tap until the agent's turn ends, so the card can say "Importing…".
  const [proposalImport, setImport] = useState<{ proposalId: string; started: boolean; failed: boolean } | null>(null);
  useEffect(() => {
    if (!proposalImport || proposalImport.failed) return;
    if (isWorking && !proposalImport.started) setImport({ ...proposalImport, started: true });
    else if (!isWorking && proposalImport.started)
      setImport(conversation?.turnStatus === "error" ? { ...proposalImport, failed: true } : null);
  }, [isWorking, proposalImport, conversation?.turnStatus]);

  // Drop the lock once the turn has moved past it, so the next send starts clean.
  useEffect(() => {
    if (submitLock && !lockHolding) clearAssistantSubmitLock(conversationId, submitLock);
  }, [conversationId, submitLock, lockHolding]);

  // Viewing a chat marks its latest reply as read; not while another screen covers it.
  const updatedAt = conversation?.updatedAt;
  useEffect(() => {
    if (visible && updatedAt != null) catchUpConversationLastRead(db.db, conversationId);
  }, [db, conversationId, updatedAt, visible]);

  // Older chats may predate the synced transcript; waking the agent backfills it. A failed
  // call is retried the next time this runs, as on the web.
  const needsBackfill = needsTranscriptBackfill(conversation, messages.length);
  useEffect(() => {
    if (!needsBackfill || backfillRef.current) return;
    backfillRef.current = true;
    void safe(api.assistant.ensureProjection({ conversationId })).then(({ error }) => {
      if (error) backfillRef.current = false;
    });
  }, [needsBackfill, conversationId]);

  // Attaching context or picking a skill asks for the composer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the nonce is the trigger.
  useEffect(() => {
    if (visible && takeComposerFocusRequest()) inputRef.current?.focus();
  }, [focusNonce, visible]);

  // Offset 0 is the bottom of an inverted list.
  const scrollToBottom = () => listRef.current?.scrollToOffset({ offset: 0, animated: true });

  const warm = () => {
    if (!isWorking) warmAgent(conversationId);
  };

  const addFiles = (picked: PickedFile[]) => {
    if (picked.length === 0) return;
    setUploadError(null);
    setAssistantFiles(conversationId, (current) => [...current, ...picked].slice(0, MAX_UPLOAD_FILES));
    warm();
  };

  const pick = async (picker: () => Promise<PickedFile[]>) => {
    try {
      addFiles(await picker());
    } catch (error) {
      setUploadError(rpcErrorMessage(error));
    }
  };

  const submit = async () => {
    const { draft: sent, files: sentFiles } = getAssistantChat(conversationId);
    const text = sent.trim();
    // Read the store, not the render: a quick second tap lands before the lock re-renders.
    if (
      offline ||
      (!text && sentFiles.length === 0) ||
      isRunning ||
      isLockHolding(getAssistantChat(conversationId).lock)
    )
      return;
    setRpcError(null);
    setUploadError(null);
    if (uploadTotalBytes(sentFiles) > MAX_UPLOAD_BYTES) {
      setUploadError("Combined upload is too large.");
      return;
    }
    // Cleared up front: comparing against the sent text after the request lost to keyboards
    // still committing a word, which left the composer full.
    setAssistantDraft(conversationId, "");
    setAssistantFiles(conversationId, []);
    inputRef.current?.clear();

    const sentOk = await sendTurn(text, sentFiles, pendingProposalSnapshot(proposal));
    if (!sentOk) {
      // Give the message back unless something new was typed in the meantime.
      setAssistantDraft(conversationId, (current) => current || sent);
      setAssistantFiles(conversationId, (current) => [...sentFiles, ...current]);
    }
  };

  /** Sends a turn; false (with the error shown) when it wasn't accepted. */
  const sendTurn = async (text: string, sentFiles: readonly PickedFile[], snapshot: ProposalSnapshot | null) => {
    setRpcError(null);
    const lock: SubmitLock = {
      kind: "sync",
      messageId: generateId(),
      submittedUpdatedAt: conversation?.updatedAt ?? null,
    };
    setAssistantSubmitLock(conversationId, lock);
    scrollToBottom();

    const uploads = sentFiles.map(toUploadFile);
    const { error, data } = await safe(
      conversation
        ? api.assistant.submitTurn({
            conversationId,
            turnId: lock.messageId,
            text,
            reasoningEffort: conversation.reasoningEffort ?? undefined,
            files: uploads,
            proposalSnapshot: snapshot ?? undefined,
          })
        : api.assistant.startConversation({
            conversationId,
            turnId: lock.messageId,
            text,
            model,
            reasoningEffort: preferredConversationReasoningEffort(model, preferredReasoningEffort),
            files: uploads,
          }),
    );
    if (error || !data.accepted) {
      clearAssistantSubmitLock(conversationId, lock);
      if (error) setRpcError(rpcErrorMessage(error));
      return false;
    }
    if (snapshot) markProposalSent(snapshot.proposalId);
    return true;
  };

  const answerQuestions = async (text: string) => {
    if (offline || isRunning || isLockHolding(getAssistantChat(conversationId).lock)) return false;
    return sendTurn(text, [], pendingProposalSnapshot(proposal));
  };
  const askFlow = useAskUserFlow(pendingQuestion, answerQuestions);

  const approveProposal = async (approved: TransactionProposal) => {
    if (offline || isRunning || isLockHolding(getAssistantChat(conversationId).lock)) return;
    const snapshot = pendingProposalSnapshot(approved, "approved");
    const count = snapshot?.rows.filter((row) => row.included).length ?? 0;
    if (!snapshot || count === 0) return;
    setProposalStatus(approved.proposalId, "approved");
    setImport({ proposalId: approved.proposalId, started: false, failed: false });
    const sentOk = await sendTurn(
      `Approved - import ${count === 1 ? "this transaction" : `these ${count} transactions`}.`,
      [],
      snapshot,
    );
    if (!sentOk) {
      setProposalStatus(approved.proposalId, "open");
      setImport(null);
    }
  };

  const registerTarget = (key: string, view: ViewInstance | null) => {
    if (view) proposalTargets.set(key, view);
    else proposalTargets.delete(key);
  };

  /**
   * Scrolls the transcript so a card ("start": its top at the top) or a row ("center") is in view.
   * The list mounts only rows near the viewport, so it first brings the card's message in, then
   * measures on screen: positions in an inverted list don't map to offsets directly.
   */
  const reveal = (key: string, align: "start" | "center") => {
    if (proposalIndex < 0) return;
    const adjust = () => {
      const target = proposalTargets.get(key);
      const list = listRef.current;
      if (!target || !list) return;
      list.getNativeScrollRef()?.measureInWindow((_listX: number, listY: number, _w: number, listHeight: number) =>
        target.measureInWindow((_x, y, _width, height) => {
          const desired = align === "start" ? listY + 12 : listY + Math.max(12, (listHeight - height) / 2);
          // Content moving down the screen means scrolling back, which is a larger offset in an inverted list.
          const offset = Math.max(0, scrollOffsetRef.current + (desired - y));
          list.scrollToOffset({ offset, animated: true });
        }),
      );
    };
    if (proposalTargets.has(key)) adjust();
    else {
      listRef.current?.scrollToIndex({ index: proposalIndex, animated: false, viewPosition: 0.5 });
      setTimeout(adjust, 100);
    }
  };

  const cancel = async () => {
    const { error } = await safe(api.assistant.cancelTurn({ conversationId }));
    if (error) setRpcError(rpcErrorMessage(error));
    else clearAssistantSubmitLock(conversationId);
  };

  const errorMessage = uploadError ?? rpcError ?? turnError;

  const expanded = inputFocused || input.trim() !== "" || files.length > 0 || askFlow !== null || proposalOpen;
  const attachButton = (
    <IconButton
      icon="plus"
      label="Attach files"
      onPress={() => setAttachOpen(true)}
      disabled={isWorking || files.length >= MAX_UPLOAD_FILES}
      className="bg-secondary"
    />
  );
  const stopButton = (
    <IconButton
      icon="square"
      label="Stop generating"
      onPress={() => void cancel()}
      className="bg-secondary"
      size={16}
    />
  );

  return (
    <ProposalChatContext.Provider
      value={{
        latestProposalId: proposal?.proposalId ?? null,
        busy: isWorking,
        approveProposal,
        importingProposalId: proposalImport && !proposalImport.failed ? proposalImport.proposalId : null,
        failedImportProposalId: proposalImport?.failed ? proposalImport.proposalId : null,
        registerTarget,
      }}
    >
      <View className="flex-1">
        <View className="flex-1">
          {messages.length === 0 && !isWorking ? (
            <ScrollView
              className="flex-1"
              contentContainerClassName="grow justify-center gap-2 px-4 py-4"
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
            >
              <EmptyState
                icon="message-circle"
                title="Ask anything"
                description="About your notes, accounts, or plans."
              />
              <SkillStarters onPick={(skill) => appendToAssistantDraft(conversationId, skillStarterPrompt(skill))} />
            </ScrollView>
          ) : (
            // Inverted: the list starts at, and stays anchored to, its newest message, including
            // when the keyboard or the composer resizes it, and only mounts the rows near the
            // viewport. Scrolling up to its end reads older messages.
            <FlatList
              ref={listRef}
              inverted
              data={messages}
              keyExtractor={(message) => message.id}
              className="flex-1"
              // A transcript shorter than the screen starts at the top (the end of an inverted list).
              contentContainerClassName="grow justify-end px-4 pt-4 pb-1"
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={100}
              onScroll={({ nativeEvent }) => {
                scrollOffsetRef.current = nativeEvent.contentOffset.y;
                setAtBottom(nativeEvent.contentOffset.y < STICK_TO_BOTTOM_THRESHOLD);
              }}
              onScrollToIndexFailed={({ averageItemLength, index }) =>
                listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false })
              }
              // Scrolled back, what's on screen stays put while replies arrive or grow below it;
              // near the bottom, the list follows the newest one. Anchored on the message before
              // the newest (index 1): the newest grows in place while it streams, which moves the
              // ones before it but not itself, so anchoring on it would let its own text slide.
              maintainVisibleContentPosition={{
                minIndexForVisible: 1,
                autoscrollToTopThreshold: STICK_TO_BOTTOM_THRESHOLD,
              }}
              onEndReachedThreshold={0.5}
              onEndReached={loadOlder}
              renderItem={({ item, index }) => (
                <MessageRow
                  message={item}
                  conversationId={conversationId}
                  // Text grows in place while the turn runs; only the newest message can still be streaming.
                  streaming={isRunning && index === 0}
                />
              )}
              // The header of an inverted list is below its newest message.
              ListHeaderComponent={
                isWorking ? (
                  <View className="flex-row items-center gap-2 pb-3">
                    <ActivityIndicator size="small" colorClassName="accent-muted-foreground" />
                    <Text className="text-muted-foreground text-sm">Thinking…</Text>
                  </View>
                ) : undefined
              }
            />
          )}
          {!atBottom && messages.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Scroll to bottom"
              onPress={scrollToBottom}
              className="absolute bottom-3 size-9 items-center justify-center self-center rounded-full border border-border bg-card shadow-md active:bg-muted"
            >
              <Icon name="arrow-down" size={18} colorClassName="accent-foreground" />
            </Pressable>
          )}
        </View>

        {!!errorMessage && (
          <View className="mx-4 mb-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2">
            <Text className="text-destructive text-xs">{errorMessage}</Text>
          </View>
        )}

        <View className="px-3 pt-1" style={{ paddingBottom: keyboardVisible ? 8 : insets.bottom + 8 }}>
          <View
            className={cn(
              "overflow-hidden border border-border bg-muted",
              expanded ? "rounded-3xl" : "flex-row items-center rounded-[26px] px-2 py-1.5",
            )}
          >
            {askFlow && <AskUserPanel flow={askFlow} busy={isWorking || offline} />}
            {!askFlow && proposal && (
              <ProposalComposerBar
                proposal={proposal}
                disabled={offline}
                onShowCard={() => reveal(proposalTargetKey(proposal.proposalId), "start")}
                onShowRow={(rowId) => reveal(proposalTargetKey(proposal.proposalId, rowId), "center")}
              />
            )}
            {files.length > 0 && (
              <View className="pt-3">
                <AttachmentChips
                  files={files}
                  onRemove={(index) =>
                    setAssistantFiles(conversationId, (current) => current.filter((_, i) => i !== index))
                  }
                />
              </View>
            )}
            {!expanded && attachButton}
            <Input
              ref={inputRef}
              value={askFlow ? askFlow.typedText : input}
              editable={!askFlow || askFlow.acceptsTyped}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              onChangeText={(text) => {
                if (askFlow) askFlow.setTyped(text);
                else setAssistantDraft(conversationId, text);
                warm();
              }}
              placeholder={
                askFlow
                  ? askFlow.acceptsTyped
                    ? "Type your own answer…"
                    : askFlow.question
                      ? "Pick an answer above"
                      : "Send, or dismiss to reply"
                  : proposalOpen
                    ? "Import, or ask for edits…"
                    : "Ask anything"
              }
              multiline
              className={cn(
                "max-h-40",
                expanded ? "min-h-12 px-4 pt-3.5 pb-1" : "min-h-10 flex-1 px-2.5 pt-2.5 pb-2.5",
              )}
            />
            {!expanded && canStop && stopButton}
            {expanded && (
              <View className="flex-row items-center gap-2 p-2">
                {attachButton}
                <View className="h-10 min-w-0 shrink flex-row items-center rounded-full bg-secondary px-1.5">
                  <ModelPicker
                    model={model}
                    locked={locked}
                    onSelect={(next: AssistantModelId) => setPreference("assistantModel", next)}
                  />
                  {modelSupportsSelectableReasoning(model) && (
                    <ReasoningEffortPicker
                      effort={reasoningEffort}
                      efforts={getModelReasoningEfforts(model)}
                      locked={effortLocked}
                      onSelect={(next: AssistantReasoningEffort) =>
                        conversation
                          ? setConversationReasoningEffort(db.db, conversation.id, next)
                          : setPreference("assistantReasoningEffort", next)
                      }
                    />
                  )}
                </View>
                <View className="ml-auto shrink-0 flex-row items-center gap-1">
                  {offline ? (
                    <View className="flex-row items-center gap-1 px-1.5">
                      <Icon name="wifi-off" size={12} colorClassName="accent-muted-foreground" />
                      <Text className="text-muted-foreground text-xs">Offline</Text>
                    </View>
                  ) : (
                    conversation && <ContextUsageRing contextTokens={conversation.contextTokens} />
                  )}
                  {canStop ? (
                    stopButton
                  ) : askFlow ? (
                    <IconButton
                      icon={askFlow.sends ? "arrow-up" : "arrow-right"}
                      label={askFlow.sends ? "Send answers" : "Next question"}
                      onPress={askFlow.next}
                      disabled={offline || isWorking || !askFlow.canNext}
                      className="bg-primary"
                      iconClassName="accent-primary-foreground"
                    />
                  ) : (
                    <IconButton
                      icon="arrow-up"
                      label="Send message"
                      onPress={() => void submit()}
                      disabled={offline || isWorking || (!input.trim() && files.length === 0)}
                      className="bg-primary"
                      iconClassName="accent-primary-foreground"
                    />
                  )}
                </View>
              </View>
            )}
          </View>
        </View>
        <ActionSheet
          visible={attachOpen}
          title="Attach"
          onClose={() => setAttachOpen(false)}
          items={[
            {
              label: "Photo library",
              icon: "image",
              onPress: () => void pick(() => pickImages(MAX_UPLOAD_FILES - files.length)),
            },
            { label: "Files", icon: "file", onPress: () => void pick(pickDocuments) },
          ]}
        />
      </View>
    </ProposalChatContext.Provider>
  );
}

function MessageRow({
  message,
  conversationId,
  streaming,
}: {
  message: ConversationMessageItem;
  conversationId: string;
  streaming: boolean;
}) {
  const content = messageContent(message, conversationId, streaming);
  // The gap to the next message is the row's own: a message that shows nothing takes no space.
  return content && <View className="pb-3">{content}</View>;
}

function messageContent(message: ConversationMessageItem, conversationId: string, streaming: boolean) {
  if (message.kind === "tool") return <ToolMessage message={message} conversationId={conversationId} />;

  if (message.role === "user") {
    const files = conversationTurnFilesFromData(message.data);
    if (!message.text && files.length === 0) return null;
    return (
      <View className="ml-12 gap-2 self-end rounded-2xl bg-primary px-3.5 py-2">
        {message.text ? (
          <Text selectable className="text-base text-primary-foreground">
            {message.text}
          </Text>
        ) : null}
        {files.length > 0 && (
          <View className="flex-row flex-wrap gap-1.5">
            {files.map((file) => (
              <View
                key={file.path}
                className="max-w-full flex-row items-center gap-1.5 rounded-md border border-primary-foreground/25 bg-primary-foreground/10 px-2 py-1"
              >
                <Icon name="file-text" size={13} colorClassName="accent-primary-foreground" />
                <Text numberOfLines={1} className="max-w-40 text-primary-foreground text-xs">
                  {file.filename}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  }

  if (!message.text) return null;

  return <Markdown markdown={message.text} streaming={streaming} />;
}
