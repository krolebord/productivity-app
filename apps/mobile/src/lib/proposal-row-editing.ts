import type {
  ProposalFlag,
  ProposalFlagOption,
  ProposalRowFields,
} from "@productivity/core/agent/transaction-proposal";
import { useSyncExternalStore } from "react";

/**
 * The proposal row open in the transaction editor (`/transaction/proposal`). A route can't take
 * callbacks, so the card hands them over here, as the web's dialog store does; `revision` makes
 * the editor start over when "Save & next" moves it to another row.
 */
export type ProposalRowEditing = {
  values: ProposalRowFields;
  flag: ProposalFlag | null;
  onSave: (values: ProposalRowFields) => void;
  onAnswer: (option: ProposalFlagOption) => void;
  /** Opens the next flagged row; absent when there is none. */
  onNext?: () => void;
  revision: number;
};

let editing: ProposalRowEditing | null = null;
let revision = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setProposalRowEditing(row: Omit<ProposalRowEditing, "revision">) {
  revision += 1;
  editing = { ...row, revision };
  for (const listener of listeners) listener();
}

export function useProposalRowEditing() {
  return useSyncExternalStore(subscribe, () => editing);
}
