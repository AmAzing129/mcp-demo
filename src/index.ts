#!/usr/bin/env node
/**
 * MCP Demo Server
 *
 * A minimal Model Context Protocol server demonstrating the three core
 * primitives: tools, resources and prompts. Communicates over stdio,
 * so it can be plugged into Claude Desktop, Claude Code, or any MCP client.
 */
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({
  name: "mcp-demo",
  version: "0.1.0",
});

// ---------------------------------------------------------------------------
// Tools — model-controlled actions the LLM can invoke
// ---------------------------------------------------------------------------

server.registerTool(
  "calculate",
  {
    title: "Calculator",
    description: "Perform basic arithmetic on two numbers",
    inputSchema: {
      operation: z.enum(["add", "subtract", "multiply", "divide"]),
      a: z.number().describe("First operand"),
      b: z.number().describe("Second operand"),
    },
  },
  async ({ operation, a, b }) => {
    if (operation === "divide" && b === 0) {
      return {
        content: [{ type: "text", text: "Error: division by zero" }],
        isError: true,
      };
    }
    const result = {
      add: a + b,
      subtract: a - b,
      multiply: a * b,
      divide: a / b,
    }[operation];
    return {
      content: [{ type: "text", text: `${a} ${operation} ${b} = ${result}` }],
    };
  }
);

server.registerTool(
  "get_current_time",
  {
    title: "Current Time",
    description: "Get the current date and time, optionally in a specific IANA timezone",
    inputSchema: {
      timezone: z
        .string()
        .optional()
        .describe('IANA timezone, e.g. "Asia/Shanghai". Defaults to server timezone.'),
    },
  },
  async ({ timezone }) => {
    try {
      const now = new Date().toLocaleString("en-US", {
        timeZone: timezone,
        dateStyle: "full",
        timeStyle: "long",
      });
      return { content: [{ type: "text", text: now }] };
    } catch {
      return {
        content: [{ type: "text", text: `Error: unknown timezone "${timezone}"` }],
        isError: true,
      };
    }
  }
);

// A tiny in-memory note store, shared by the tool below and the resource section
const notes = new Map<string, string>();
notes.set("welcome", "Welcome to the MCP demo server!");

server.registerTool(
  "add_note",
  {
    title: "Add Note",
    description: "Save a note that can later be read via the note:// resources",
    inputSchema: {
      name: z.string().describe("Unique note name (used in the note:// URI)"),
      content: z.string().describe("Note content"),
    },
  },
  async ({ name, content }) => {
    notes.set(name, content);
    return {
      content: [{ type: "text", text: `Saved note "${name}" (${content.length} chars). Read it at note://${name}` }],
    };
  }
);

// ---------------------------------------------------------------------------
// Resources — application-controlled data the client can read
// ---------------------------------------------------------------------------

server.registerResource(
  "server-info",
  "info://server",
  {
    title: "Server Info",
    description: "Static information about this demo server",
    mimeType: "application/json",
  },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(
          {
            name: "mcp-demo",
            version: "0.1.0",
            primitives: ["tools", "resources", "prompts"],
            transport: "stdio",
          },
          null,
          2
        ),
      },
    ],
  })
);

server.registerResource(
  "note",
  new ResourceTemplate("note://{name}", {
    list: async () => ({
      resources: [...notes.keys()].map((name) => ({
        uri: `note://${name}`,
        name,
        mimeType: "text/plain",
      })),
    }),
  }),
  {
    title: "Notes",
    description: "Notes saved via the add_note tool",
  },
  async (uri, { name }) => {
    const content = notes.get(name as string);
    if (content === undefined) {
      throw new Error(`Note not found: ${name}`);
    }
    return {
      contents: [{ uri: uri.href, mimeType: "text/plain", text: content }],
    };
  }
);

// ---------------------------------------------------------------------------
// Prompts — user-controlled templates exposed to the client
// ---------------------------------------------------------------------------

server.registerPrompt(
  "code_review",
  {
    title: "Code Review",
    description: "Review a piece of code for bugs and improvements",
    argsSchema: {
      code: z.string().describe("The code to review"),
      language: z.string().optional().describe("Programming language of the code"),
    },
  },
  ({ code, language }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Please review the following ${language ?? ""} code for bugs, readability and potential improvements:\n\n\`\`\`${language ?? ""}\n${code}\n\`\`\``,
        },
      },
    ],
  })
);

server.registerPrompt(
  "summarize_notes",
  {
    title: "Summarize Notes",
    description: "Summarize all notes stored on this server",
  },
  () => {
    const all = [...notes.entries()]
      .map(([name, content]) => `## ${name}\n${content}`)
      .join("\n\n");
    return {
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Summarize the following notes in a few bullet points:\n\n${all}`,
          },
        },
      ],
    };
  }
);

// ---------------------------------------------------------------------------
// Start the server over stdio
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout is reserved for the protocol — log to stderr
  console.error("MCP demo server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
