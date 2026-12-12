import React, { useState, useRef, useEffect } from "react";
import { db } from "../firebaseConfig";
import { arrayUnion, collection, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { Send, Bot, Edit3, Menu, PanelLeftOpen } from "lucide-react";
import TextareaAutosize from "react-textarea-autosize";
import TypewriterText from "./TypewriterText";
import ThinkingIndicator from "./ThinkingIndicator";
import PersonaSelector, { PERSONAS } from "./PersonaSelector";
import ShareButton from "./ShareButton";
import { chatErrorMessage, echoApi, logClientTiming } from "../utils/echoApi";

const MAX_INPUT_LENGTH = 10000;
const encoder = new TextEncoder();

function conversationHistory(messages) {
  const history = [];
  let bytes = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const { role, content, isError } = messages[index];
    if (isError || !["user", "assistant"].includes(role) || typeof content !== "string") continue;
    bytes += encoder.encode(content).byteLength;
    if (bytes > 100_000) {
      if (history.at(-1)?.role === "assistant") history.pop();
      break;
    }
    history.push({ role, content });
  }
  return history.reverse();
}

export default function Chat({ user, activeChatId, setActiveChatId, isSidebarOpen, toggleSidebar }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(Boolean(activeChatId));
  const [historyError, setHistoryError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveFailureId, setSaveFailureId] = useState(null);
  const [selectedPersona, setSelectedPersona] = useState("default");
  const [showPersonaDropdown, setShowPersonaDropdown] = useState(false);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const activeRequest = useRef(null);
  const saveQueue = useRef([]);
  const saving = useRef(false);
  const newChatFields = useRef(null);
  const personaTriggerRef = useRef(null);
  // App remounts this view on navigation. A newly saved chat adopts its ID in place.
  const initialChatId = useRef(activeChatId);
  const chatIdRef = useRef(activeChatId);
  const loading = pending?.status === "sending";
  let displayMessages = pending ? [...messages, pending.userMessage] : messages;
  const pendingErrorId = pending?.error && `${pending.userMessage.id}-error`;
  if (pendingErrorId) {
    displayMessages = [...displayMessages, {
      id: pendingErrorId,
      role: "assistant",
      content: pending.error,
      timestamp: pending.userMessage.timestamp,
      isError: true,
    }];
  }
  const retryClass = "text-xs text-teal-400 hover:text-teal-300 disabled:opacity-50";

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending]);

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, []);

  useEffect(() => {
    const chatId = initialChatId.current;
    if (!chatId) return;
    let current = true;
    getDoc(doc(db, "chats", chatId)).then((snapshot) => {
      if (!snapshot.exists()) throw new Error("chat-not-found");
      const savedMessages = snapshot.data().messages;
      if (current) setMessages(Array.isArray(savedMessages) ? savedMessages : []);
    }).catch(() => {
      if (current) setHistoryError(true);
    }).finally(() => {
      if (current) setHistoryLoading(false);
    });
    return () => { current = false; };
  }, [loadAttempt]);

  function retryHistory() {
    setHistoryLoading(true);
    setHistoryError(false);
    setLoadAttempt((attempt) => attempt + 1);
  }

  async function saveExchanges() {
    if (saving.current || !saveQueue.current.length) return;
    saving.current = true;
    setSaveFailureId(null);
    let startedAt;
    try {
      while (saveQueue.current.length) {
        startedAt = performance.now();
        const batch = saveQueue.current.slice();
        const update = {
          messages: arrayUnion(...batch.flatMap(({ userMessage, assistantMessage }) => [userMessage, assistantMessage])),
          updatedAt: serverTimestamp(),
        };
        const { chatRef } = batch[0];
        if (newChatFields.current) {
          await setDoc(chatRef, { ...newChatFields.current, ...update }, { merge: true });
          newChatFields.current = null;
        } else {
          await updateDoc(chatRef, update);
        }
        saveQueue.current.splice(0, batch.length);
        logClientTiming("firestore_save", startedAt, { outcome: "ok", exchanges: batch.length });
      }
    } catch (error) {
      setSaveFailureId(saveQueue.current[0]?.assistantMessage.id ?? null);
      logClientTiming("firestore_save", startedAt, { outcome: error.code || "error" });
    } finally {
      saving.current = false;
    }
  }

  async function sendTurn(turn) {
    if (activeRequest.current || historyLoading || historyError) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPending({ ...turn, status: "sending", error: null });
    const { userMessage, persona } = turn;

    try {
      const reply = await echoApi.sendChat(user, {
        turnId: userMessage.id,
        message: userMessage.content,
        conversationHistory: conversationHistory(messages),
        systemInstruction: PERSONAS[persona].prompt,
        temperature: PERSONAS[persona].temperature,
      }, controller.signal);
      if (activeRequest.current !== controller) return;

      const assistantMessage = {
        id: `${userMessage.id}-reply`,
        role: "assistant",
        content: reply,
        timestamp: new Date().toISOString(),
      };
      const isNew = !chatIdRef.current;
      const chatRef = isNew ? doc(collection(db, "chats")) : doc(db, "chats", chatIdRef.current);
      if (isNew) {
        const titleText = userMessage.content.replace(/\s+/g, " ");
        const characters = [...titleText];
        newChatFields.current = {
          userId: user.uid,
          title: characters.length > 50 ? `${characters.slice(0, 47).join("")}...` : titleText,
          createdAt: new Date(userMessage.timestamp),
        };
        chatIdRef.current = chatRef.id;
        setActiveChatId(chatRef.id);
      }
      setMessages((previous) => [...previous, userMessage, assistantMessage]);
      setPending(null);
      saveQueue.current.push({ chatRef, userMessage, assistantMessage });
      void saveExchanges();
    } catch (error) {
      if (activeRequest.current === controller && !controller.signal.aborted) {
        setPending({ ...turn, status: "failed", error: chatErrorMessage(error) });
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }

  function stopGeneration() {
    const controller = activeRequest.current;
    if (!controller) return;
    activeRequest.current = null;
    controller.abort();
    setPending((turn) => turn && { ...turn, status: "stopped", error: null });
  }

  function handleSend(event) {
    event.preventDefault();
    const content = input.trim();
    if (!content || activeRequest.current || historyLoading || historyError) return;
    setInput("");
    if (pending?.userMessage.content === content && pending.persona === selectedPersona) {
      void sendTurn(pending);
      return;
    }
    void sendTurn({
      userMessage: {
        id: crypto.randomUUID(),
        role: "user",
        content,
        timestamp: new Date().toISOString(),
      },
      persona: selectedPersona,
    });
  }

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-richBlack">
      {/* Header - Premium Glassmorphism */}
      <header className="glass sticky top-0 z-20 px-4 md:px-6 py-3 md:py-4 flex items-center justify-between flex-shrink-0 shadow-lg shadow-black/10">
        <div className="flex items-center gap-2 md:gap-3">
          {/* Mobile Hamburger Menu - 44px touch target */}
          <button
            onClick={toggleSidebar}
            aria-label="Open navigation menu"
            className="md:hidden p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-white/5 rounded-xl transition-all duration-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50"
            title="Open menu"
          >
            <Menu className="w-5 h-5 text-gray-400" aria-hidden="true" />
          </button>

          {/* Desktop Sidebar Toggle - Only show when sidebar is closed */}
          {!isSidebarOpen && (
            <button
              onClick={toggleSidebar}
              aria-label="Open sidebar"
              className="hidden md:flex p-2.5 min-w-[44px] min-h-[44px] items-center justify-center hover:bg-white/5 rounded-xl transition-all duration-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50"
              title="Open sidebar"
            >
              <PanelLeftOpen
                className="w-5 h-5 text-gray-400"
                aria-hidden="true"
              />
            </button>
          )}

          {/* Logo with premium glow */}
          <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-gradient-to-br from-teal-500 to-teal-600 flex items-center justify-center shadow-lg shadow-teal-500/25 ring-1 ring-white/10">
            <Bot className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-semibold text-[15px] tracking-tight">Echo</h1>
            <p className="text-xs text-gray-500 hidden sm:block tracking-wide italic">
              Where your voice echoes through intelligence
            </p>
          </div>
        </div>

        {/* Persona Selector - Premium button */}
        <div className="relative">
          <button
            ref={personaTriggerRef}
            onClick={() => setShowPersonaDropdown(!showPersonaDropdown)}
            aria-label="Change AI mode"
            aria-expanded={showPersonaDropdown}
            aria-haspopup="menu"
            className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-teal-600/20 hover:bg-teal-600/30 border border-teal-500/20 hover:border-teal-500/30 transition-all duration-200 active:scale-95 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50"
            title="Change AI Mode"
          >
            <Edit3 className="w-4 h-4 text-teal-400" aria-hidden="true" />
          </button>

          {/* Persona Dropdown Menu */}
          <PersonaSelector
            selectedPersona={selectedPersona}
            onPersonaChange={setSelectedPersona}
            isOpen={showPersonaDropdown}
            onClose={() => setShowPersonaDropdown(false)}
            triggerRef={personaTriggerRef}
          />
        </div>
      </header>

      {/* Messages Area - Clean background with scroll chaining prevention */}
      <div
        className="flex-1 overflow-y-auto overflow-x-hidden custom-scroll bg-gradient-to-b from-richBlack to-[#0a0a0a]"
        style={{ overscrollBehavior: "contain" }}
      >
        {historyError ? (
          <div role="alert" className="max-w-3xl mx-auto px-4 md:px-6 py-8 text-sm text-gray-400">
            Echo could not load this conversation. <button type="button" className={retryClass} onClick={retryHistory}>Retry</button>
          </div>
        ) : historyLoading ? (
          <div className="max-w-3xl mx-auto px-4 md:px-6 py-8">
            <ThinkingIndicator />
          </div>
        ) : displayMessages.length === 0 ? (
          <div className="text-center py-8 md:py-20 animate-fade-in px-3 md:px-4">
            {/* Premium Logo */}
            <div className="inline-flex items-center justify-center w-12 h-12 md:w-20 md:h-20 rounded-xl md:rounded-2xl bg-gradient-to-br from-teal-500 to-teal-600 mb-4 md:mb-6 shadow-2xl shadow-teal-500/20 ring-1 ring-white/10">
              <Bot className="w-6 h-6 md:w-10 md:h-10 text-white" />
            </div>
            <h2 className="text-xl md:text-3xl font-semibold mb-2 md:mb-3 tracking-tight">
              Welcome to Echo
            </h2>
            <p className="text-gray-500 mb-6 md:mb-10 text-xs md:text-base max-w-md mx-auto leading-relaxed italic">
              Where your voice echoes through intelligence
            </p>

            {/* Starter Prompts - Compact on mobile */}
            <div className="grid grid-cols-2 gap-2 md:gap-3 max-w-2xl mx-auto">
              {[
                "What can you help me with?",
                "Explain quantum computing",
                "Write a short story",
                "Give me productivity tips",
              ].map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => setInput(prompt)}
                  className="glass-card px-3 md:px-4 py-3 md:py-4 min-h-[44px] md:min-h-[56px] rounded-lg md:rounded-xl text-left hover:bg-white/5 hover:border-white/10 transition-all duration-300 active:scale-[0.98] group focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50"
                >
                  <p className="text-xs md:text-sm text-gray-400 group-hover:text-white transition-colors leading-relaxed break-words">
                    {prompt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col py-4">
            {displayMessages.map((message, index) => (
              <div
                key={message.id}
                className={`w-full py-5 md:py-6 ${
                  message.role === "user" ? "bg-white/[0.02]" : ""
                }`}
              >
                <div className="max-w-3xl mx-auto px-4 md:px-6 flex gap-4">
                  {/* Avatar - Premium styling */}
                  {message.role === "assistant" ? (
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-600 flex items-center justify-center flex-shrink-0 shadow-md shadow-teal-500/20 ring-1 ring-white/10">
                      <Bot className="w-4 h-4 text-white" />
                    </div>
                  ) : (
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-gray-600 to-gray-700 text-white flex items-center justify-center flex-shrink-0 font-medium text-sm ring-1 ring-white/10">
                      {user?.displayName?.charAt(0) ||
                        user?.email?.charAt(0)?.toUpperCase() ||
                        "U"}
                    </div>
                  )}

                  {/* Message Content - Premium typography with word break */}
                  <div className="flex-1 min-w-0 overflow-x-hidden">
                    <p className="text-[11px] uppercase tracking-wider text-gray-500 mb-2 font-medium">
                      {message.role === "assistant" ? "Echo" : "You"}
                    </p>
                    {message.isError ? (
                      <p role="alert" className="text-gray-300 break-words">{message.content}</p>
                    ) : message.role === "assistant" ? (
                      <div className="break-words overflow-wrap-anywhere">
                        <TypewriterText
                          content={message.content}
                          speed={8}
                          chunkSize={4}
                        />
                      </div>
                    ) : (
                      <p className="text-gray-200 whitespace-pre-wrap leading-[1.75] text-[15px] break-words overflow-wrap-anywhere">
                        {message.content}
                      </p>
                    )}

                    {/* Timestamp and Actions - Subtle styling */}
                    <div className="flex items-center gap-3 mt-3 flex-wrap">
                      <p className="text-xs text-gray-500">
                        {new Date(message.timestamp).toLocaleTimeString()}
                      </p>

                      {(message.id === pendingErrorId ||
                        (pending?.status === "stopped" && message.id === pending.userMessage.id)) && (
                        <button type="button" className={retryClass} onClick={() => void sendTurn(pending)}>
                          Retry message
                        </button>
                      )}

                      {message.id === saveFailureId && (
                        <>
                          <span role="status" className="text-xs text-gray-400">Could not save this reply to history.</span>
                          <button type="button" className={retryClass} onClick={() => void saveExchanges()}>
                            Retry saving
                          </button>
                        </>
                      )}

                      {/* Share Button - Only show for AI responses */}
                      {message.role === "assistant" && !message.isError && (
                        <ShareButton
                          question={displayMessages[index - 1]?.role === "user" ? displayMessages[index - 1].content : "User question"}
                          answer={message.content}
                          conversationId={chatIdRef.current}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {/* Thinking Indicator - Modern bouncing dots animation */}
            {loading && (
              <div className="w-full py-8">
                <div className="max-w-3xl mx-auto px-4">
                  <ThinkingIndicator />
                </div>
              </div>
            )}
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Area - Premium floating style */}
      <div className="flex-shrink-0 bg-gradient-to-t from-[#0a0a0a] via-[#0a0a0a] to-transparent pt-2">
        <div
          className="max-w-3xl mx-auto px-3 md:px-4 pb-4 md:pb-6"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <form onSubmit={handleSend} className="relative">
            {/* Input Container - Premium glass effect */}
            <div className="input-glass rounded-2xl md:rounded-[22px] overflow-hidden transition-all duration-300 hover:shadow-[0_20px_40px_-12px_rgba(0,0,0,0.4)] focus-within:ring-1 focus-within:ring-teal-500/30 focus-within:shadow-teal-500/5">
              <div className="flex items-end gap-2 md:gap-3 p-3 md:p-4 pl-5 md:pl-6">
                {/* Auto-resize Textarea - Premium typography */}
                <div className="flex-1 relative">
                  <TextareaAutosize
                    ref={inputRef}
                    value={input}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value.length <= MAX_INPUT_LENGTH) {
                        setInput(value);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend(e);
                      }
                    }}
                    placeholder="Message Echo..."
                    disabled={loading}
                    minRows={1}
                    maxRows={8}
                    maxLength={MAX_INPUT_LENGTH}
                    className="w-full bg-transparent text-white placeholder-gray-500 resize-none outline-none py-2 leading-relaxed disabled:opacity-50 max-h-[200px] md:max-h-[300px] overflow-y-auto custom-scroll"
                    style={{
                      fontSize: "16px",
                      lineHeight: "26px",
                      letterSpacing: "-0.01em",
                    }}
                  />
                  {/* Character counter - shows when approaching limit */}
                  {input.length > MAX_INPUT_LENGTH * 0.8 && (
                    <div
                      className={`absolute -top-6 right-0 text-xs ${
                        input.length >= MAX_INPUT_LENGTH
                          ? "text-red-400"
                          : "text-gray-500"
                      }`}
                    >
                      {input.length.toLocaleString()}/
                      {MAX_INPUT_LENGTH.toLocaleString()}
                    </div>
                  )}
                </div>

                {/* Send/Stop Button - Premium styling with focus ring */}
                {loading ? (
                  <button
                    type="button"
                    onClick={stopGeneration}
                    className="flex-shrink-0 p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-white text-black hover:bg-gray-100 transition-all duration-200 shadow-lg shadow-black/20 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50 focus-visible:ring-offset-2 focus-visible:ring-offset-[#2f2f2f]"
                    title="Stop generating"
                  >
                    <svg
                      className="w-5 h-5"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() || historyLoading || historyError}
                    className={`flex-shrink-0 p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50 focus-visible:ring-offset-2 focus-visible:ring-offset-[#2f2f2f] ${
                      input.trim() && !historyLoading && !historyError
                        ? "bg-white text-black hover:bg-gray-100 shadow-lg shadow-black/20 hover:shadow-xl hover:shadow-black/30 active:scale-95"
                        : "bg-white/10 text-gray-600 cursor-not-allowed"
                    }`}
                    title="Send message"
                  >
                    <Send className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>

            {/* Helper Text - Premium subtle styling */}
            <div className="hidden sm:block text-center mt-3 text-[11px] text-gray-600 tracking-wide">
              <span>Press Enter to send · Shift + Enter for new line</span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
