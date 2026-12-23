import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { DbToolsAccess } from "@sqlite-sync/ai";
import { createDbMcpInstructions, registerDbTools } from "@sqlite-sync/ai/mcp";
import { inAppLinkUrl } from "@/lib/in-app-link-url";
import { getMcpTokenAuth, type McpTokenAuth } from "@/lib/mcp-token";
import { getUserDbStub } from "@/lib/user-db-stub";
import { registerTaskTools } from "./task-tools";

export const MCP_PATH = "/mcp";

const MCP_OVERVIEW = [
  "This server holds the signed-in user's personal productivity data: notes, tasks, habits, financial accounts, and transactions.",
  "Use it when the user asks about their own notes, plans, schedule, spending, or balances.",
  "For what is planned on a day or week, use getAgenda: it matches the app's Today view and resolves dates in the user's timezone.",
  `To give the user a link that opens a row in the app, use ${inAppLinkUrl({ table: "item", id: "ID" })} for a note or task; account, transaction_entry and habit rows work the same way in place of item. Only use ids returned by a tool.`,
].join("\n");
const MCP_WRITE_NOTE = [
  "Create and change tasks with createTask and updateTask; use mutateDb only for changes they do not cover.",
  "Writes sync to the user's devices immediately.",
].join("\n");

function createMcpServer(auth: McpTokenAuth): McpServer {
  const mutations = auth.access === "read-write";
  const server = new McpServer(
    { name: "productivity-app", version: "0.1.0" },
    {
      instructions: createDbMcpInstructions({
        overview: mutations ? `${MCP_OVERVIEW}\n${MCP_WRITE_NOTE}` : MCP_OVERVIEW,
        mutations,
      }),
    },
  );

  registerDbTools(server, {
    mutations,
    access: async (): Promise<DbToolsAccess> => {
      const stub = await getUserDbStub(auth.userId);
      return {
        getSchemaDoc: () => stub.getSchemaDoc(),
        query: (input) => stub.query(input),
        ...(mutations ? { mutate: (input) => stub.mutate(input) } : {}),
      };
    },
  });
  registerTaskTools(server, { userId: auth.userId, mutations });

  return server;
}

export async function mcpHandler(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  }

  const auth = await getMcpTokenAuth(request);
  if (!auth) {
    return new Response("Unauthorized", { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await createMcpServer(auth).connect(transport);
  return transport.handleRequest(request);
}
