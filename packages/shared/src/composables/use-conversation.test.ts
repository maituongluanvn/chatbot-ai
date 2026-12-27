import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type EffectScope, effectScope, type Ref, ref } from "vue";
import type { ChatMessage } from "../schemas";
import { useConversation } from "./use-conversation";

const message = (id: string, role: "user" | "assistant", text: string): ChatMessage => ({
  id,
  role,
  parts: [{ type: "text", text }],
});

/** The server side of each socket. The real server is covered in apps/api and tests/e2e. */
class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static all: FakeSocket[] = [];
  static open = () => FakeSocket.all.filter((socket) => socket.readyState === FakeSocket.OPEN);

  readyState = FakeSocket.CONNECTING;
  binaryType = "blob";
  received: { type: string; id?: string; probeId?: string }[] = [];

  constructor(readonly url: string) {
    super();
    FakeSocket.all.push(this);
    setTimeout(() => {
      if (this.readyState !== FakeSocket.CONNECTING) return;
      this.readyState = FakeSocket.OPEN;
      this.dispatchEvent(new Event("open"));
    });
  }

  send(data: string) {
    const frame = JSON.parse(data);
    this.received.push(frame);
    if (frame.type === "cf_agent_stream_resume_request") {
      if (running) this.reply({ type: "cf_agent_stream_resuming", id: running.id });
      else {
        const { probeId } = frame;
        this.reply({ type: "cf_agent_stream_resume_none", probeId, reason: "idle" });
      }
    }
    if (frame.type === "cf_agent_stream_resume_ack") {
      for (const chunk of running?.chunks ?? []) this.chunk(frame.id, chunk, true);
    }
  }

  reply(frame: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
  }

  chunk(id: string, chunk: unknown, replay = false) {
    const body = JSON.stringify(chunk);
    this.reply({ type: "cf_agent_use_chat_response", id, body, done: false, replay });
  }

  end(id: string, error?: string) {
    this.reply({
      type: "cf_agent_use_chat_response",
      id,
      body: error ?? "",
      done: true,
      error: !!error,
    });
  }

  close(code = 1000) {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.dispatchEvent(Object.assign(new Event("close"), { code, reason: "", wasClean: true }));
  }
}

let stored: ChatMessage[] = [];
let running: { id: string; chunks: unknown[] } | null = null;
let httpStatus = 200;

const start = { type: "start", messageId: "a1" };
const textStart = { type: "text-start", id: "t" };
const delta = (text: string) => ({ type: "text-delta", id: "t", delta: text });

describe("useConversation", () => {
  let scope: EffectScope;

  const open = async (id: string | Ref<string> = "one") => {
    const chat = scope.run(() => useConversation(id, { host: "localhost" }));
    if (!chat) throw new Error("No scope");
    await vi.waitFor(() => expect(chat.status.value).not.toBe("connecting"));
    return chat;
  };
  type Conversation = Awaited<ReturnType<typeof open>>;

  const texts = (chat: Conversation) =>
    chat.messages.value.map(({ parts }) =>
      parts.map((part) => (part.type === "text" ? part.text : "")).join(""),
    );

  /** The ID of the chat request the socket received. */
  const requestId = (socket: FakeSocket) =>
    vi.waitFor(() => {
      const frame = socket.received.find(({ type }) => type === "cf_agent_use_chat_request");
      if (!frame?.id) throw new Error("No request yet");
      return frame.id;
    });

  beforeEach(() => {
    stored = [];
    running = null;
    httpStatus = 200;
    FakeSocket.all = [];
    scope = effectScope();
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(stored, { status: httpStatus })),
    );
  });

  afterEach(() => {
    scope.stop();
    vi.unstubAllGlobals();
  });

  it("loads the saved messages", async () => {
    stored = [message("u1", "user", "Hello"), message("a1", "assistant", "Hi")];
    const chat = await open();
    expect(texts(chat)).toEqual(["Hello", "Hi"]);
    expect(chat.status.value).toBe("ready");
  });

  it("sends only the new message and streams the answer", async () => {
    stored = [message("u0", "user", "Old"), message("a0", "assistant", "Old answer")];
    const chat = await open();
    const [socket] = FakeSocket.open();

    expect(chat.send("Hello")).toBe(true);
    const id = await requestId(socket);
    const request = socket.received.find((frame) => frame.id === id) as unknown as {
      init: { body: string };
    };
    expect(JSON.parse(request.init.body).messages).toHaveLength(1);
    expect(chat.status.value).toBe("thinking");

    for (const chunk of [start, textStart, delta("Hi "), delta("there")]) socket.chunk(id, chunk);
    await vi.waitFor(() => expect(texts(chat).at(-1)).toBe("Hi there"));
    expect(chat.status.value).toBe("streaming");

    socket.end(id);
    await vi.waitFor(() => expect(chat.status.value).toBe("ready"));
  });

  const bodyOf = (socket: FakeSocket, id: string) => {
    const request = socket.received.find((frame) => frame.id === id) as unknown as {
      init: { body: string };
    };
    return JSON.parse(request.init.body);
  };
  const conversation = [
    message("u1", "user", "One"),
    message("a1", "assistant", "First"),
    message("u2", "user", "Two"),
    message("a2", "assistant", "Second"),
  ];

  it("edits a message by naming it, without sending the history", async () => {
    stored = conversation;
    const chat = await open();
    const [socket] = FakeSocket.open();
    expect(chat.edit("u1", "ONE")).toBe(true);
    const body = bodyOf(socket, await requestId(socket));
    expect(body).toMatchObject({ trigger: "submit-message", replaces: "u1" });
    expect(body.messages).toHaveLength(1);
    expect(texts(chat)).toEqual(["ONE"]);
  });

  it("regenerates an answer by naming it", async () => {
    stored = conversation;
    const chat = await open();
    const [socket] = FakeSocket.open();
    expect(chat.regenerate("a2")).toBe(true);
    const body = bodyOf(socket, await requestId(socket));
    expect(body).toMatchObject({ trigger: "regenerate-message", messageId: "a2" });
    expect(body.messages).toBeUndefined();
    expect(texts(chat)).toEqual(["One", "First", "Two"]);
  });

  it("shows the messages again when the server refuses an edit", async () => {
    stored = conversation;
    const chat = await open();
    const [socket] = FakeSocket.open();
    chat.edit("u1", "ONE");
    socket.end(await requestId(socket), "The message was not accepted.");
    await vi.waitFor(() => expect(texts(chat)).toEqual(["One", "First", "Two", "Second"]));
    expect(chat.error.value).toBe("The message was not accepted.");
    expect(chat.unsent.value).toBeNull();
  });

  const file = {
    id: crypto.randomUUID(),
    name: "a.png",
    mime: "image/png" as const,
    size: 3,
  };

  it("sends files without text, and keeps them when the message is edited", async () => {
    stored = [
      { id: "u1", role: "user", parts: [{ type: "data-file", data: file }] },
      message("a1", "assistant", "A cat"),
    ];
    const chat = await open();
    const [socket] = FakeSocket.open();
    chat.edit("u1", "What is it?");
    const body = bodyOf(socket, await requestId(socket));
    expect(body.messages[0].parts).toEqual([
      { type: "data-file", data: file },
      { type: "text", text: "What is it?" },
    ]);
  });

  it("takes back a message that the server refuses", async () => {
    const chat = await open();
    const [socket] = FakeSocket.open();
    expect(chat.send("What is it?", [file])).toBe(true);
    socket.end(await requestId(socket), "This model cannot read images.");
    await vi.waitFor(() => expect(chat.messages.value).toEqual([]));
    expect(chat.error.value).toBe("This model cannot read images.");
    expect(chat.unsent.value).toEqual({ text: "What is it?", files: [file] });

    expect(chat.send("Hello")).toBe(true);
    expect(chat.unsent.value).toBeNull();
  });

  it("changes nothing while an answer is written", async () => {
    stored = conversation;
    const chat = await open();
    chat.send("Three");
    expect(chat.edit("u1", "ONE")).toBe(false);
    expect(chat.regenerate("a1")).toBe(false);
    expect(chat.edit("nope", "x")).toBe(false);
  });

  it("passes on the title that the server gives", async () => {
    const chat = await open();
    FakeSocket.open()[0].reply({ type: "chatbot_title", title: "Baking" });
    expect(chat.title.value).toBe("Baking");
  });

  it("continues a running answer after a lost connection, with its text once", async () => {
    const chat = await open();
    const [first] = FakeSocket.open();
    chat.send("Hello");
    const id = await requestId(first);
    stored = [message("u1", "user", "Hello")];
    running = { id, chunks: [start, textStart, delta("One "), delta("two ")] };
    for (const chunk of running.chunks) first.chunk(id, chunk);
    await vi.waitFor(() => expect(texts(chat).at(-1)).toBe("One two "));

    first.close(1006);
    await vi.waitFor(() => expect(chat.status.value).toBe("connecting"));
    expect(chat.isReconnecting.value).toBe(true);
    expect(chat.error.value).toBeNull();
    running.chunks.push(delta("three "));

    await vi.waitFor(() => expect(FakeSocket.open()).toHaveLength(1), 8000);
    const [second] = FakeSocket.open();
    await vi.waitFor(() => expect(texts(chat)).toEqual(["Hello", "One two three "]));
    second.chunk(id, delta("four"));
    second.end(id);

    await vi.waitFor(() => expect(chat.status.value).toBe("ready"));
    expect(texts(chat)).toEqual(["Hello", "One two three four"]);
  }, 12_000);

  it("shows an answer that another tab asked for", async () => {
    const chat = await open();
    const [socket] = FakeSocket.open();
    socket.reply({ type: "cf_agent_chat_messages", messages: [message("u1", "user", "Hello")] });
    running = { id: "other", chunks: [start, textStart, delta("One ")] };
    socket.chunk("other", delta("One "));
    await vi.waitFor(() => expect(texts(chat)).toEqual(["Hello", "One "]));

    socket.chunk("other", delta("two"));
    socket.end("other");
    await vi.waitFor(() => expect(texts(chat)).toEqual(["Hello", "One two"]));
  });

  it("Stop cancels the answer on the server and keeps the partial text", async () => {
    const chat = await open();
    const [socket] = FakeSocket.open();
    chat.send("Hello");
    const id = await requestId(socket);
    for (const chunk of [start, textStart, delta("Partial")]) socket.chunk(id, chunk);
    await vi.waitFor(() => expect(texts(chat).at(-1)).toBe("Partial"));

    await chat.stop();
    expect(socket.received).toContainEqual({ type: "cf_agent_chat_request_cancel", id });
    expect(chat.status.value).toBe("ready");
    expect(texts(chat)).toEqual(["Hello", "Partial"]);
  });

  it("shows a model error and stays usable", async () => {
    const chat = await open();
    const [socket] = FakeSocket.open();
    chat.send("Hello");
    socket.end(await requestId(socket), "The model could not answer.");
    await vi.waitFor(() => expect(chat.status.value).toBe("error"));
    expect(chat.error.value).toBe("The model could not answer.");

    expect(chat.send("Again")).toBe(true);
    expect(chat.error.value).toBeNull();
  });

  it("leaves no open socket when the conversation changes or the page closes", async () => {
    const id = ref("one");
    const chat = await open(id);
    id.value = "two";
    await vi.waitFor(() => expect(chat.status.value).toBe("ready"));
    expect(FakeSocket.open().map(({ url }) => new URL(url).pathname)).toEqual([
      "/agents/chat-agent/two",
    ]);

    scope.stop();
    expect(FakeSocket.open()).toEqual([]);
  });

  it.each([
    [404, "not-found"],
    [401, "signed-out"],
    [403, "signed-out"],
  ])("stops trying when the server answers %i", async (status, expected) => {
    httpStatus = status;
    const chat = await open();
    expect(chat.status.value).toBe(expected);
    expect(FakeSocket.open()).toEqual([]);
    expect(chat.send("Hello")).toBe(false);
  });
});
