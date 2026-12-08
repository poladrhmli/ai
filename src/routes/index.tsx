import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  History,
  Image as ImageIcon,
  MessageSquare,
  Paperclip,
  Plus,
  Reply,
  Send,
  Sparkles,
  Square,
  X,
  Maximize2,
  Pin,
  Pencil,
  Check,
  Trash2,
  AlertTriangle,
  User,
  LogOut,
} from "lucide-react";
import { sendChat } from "@/lib/chat.functions";
import { extractOfficeOrPdf } from "@/lib/file-extractors";
import { Button, CopyButton } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/")({
  component: ChatPage,
  head: () => ({
    meta: [
      { title: "Suni İntelekt — Senzursuz AI Söhbət" },
      {
        name: "description",
        content:
          "Azərbaycan dilində senzursuz, açıq və azad süni intelekt asistanı.",
      },
    ],
  }),
});

type Attachment = {
  kind: "image" | "text";
  name?: string;
  mimeType?: string;
  data: string;
};
type Msg = {
  role: "user" | "assistant";
  content: string;
  attachments?: Attachment[];
};
type ChatSession = {
  id: string;
  title: string;
  messages: Msg[];
  createdAt: number;
  updatedAt: number;
  isPinned?: boolean;
};

const CHAT_SESSIONS_KEY = "chat-sessions";
const ACTIVE_CHAT_KEY = "active-chat-id";
const LEGACY_CHAT_KEY = "chat-history";
const USER_NAME_KEY = "chat-user-name";

const chatDateFormatter = new Intl.DateTimeFormat("az-AZ", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const formatChatDate = (timestamp: number) =>
  chatDateFormatter.format(new Date(timestamp));

const makeChatId = () =>
  globalThis.crypto?.randomUUID?.() ?? `chat-${Date.now()}-${Math.random()}`;

const makeTitle = (text: string) => {
  const firstLine = text.split("\n")[0]?.trim() || "Yeni söhbət";
  return firstLine.length > 42 ? `${firstLine.slice(0, 42)}…` : firstLine;
};

const isMsg = (value: unknown): value is Msg => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Msg>;
  return (
    (candidate.role === "user" || candidate.role === "assistant") &&
    typeof candidate.content === "string"
  );
};

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ATTACHMENTS = 6;

const readFileAsDataURL = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const readFileAsText = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });

const isLikelyTextFile = (file: File) => {
  if (file.type.startsWith("text/")) return true;
  if (/json|xml|yaml|csv|javascript|typescript|sql|html|markdown/i.test(file.type))
    return true;
  return /\.(txt|md|json|csv|xml|ya?ml|log|js|ts|tsx|jsx|py|sql|html|css|sh)$/i.test(
    file.name,
  );
};

const sortSessions = (sessions: ChatSession[]): ChatSession[] => {
  return [...sessions].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return b.updatedAt - a.updatedAt;
  });
};

const normalizeSessions = (value: unknown): ChatSession[] => {
  if (!Array.isArray(value)) return [];

  const raw = value
    .map((item): ChatSession | null => {
      if (!item || typeof item !== "object") return null;
      const candidate = item as Partial<ChatSession>;
      const messages = Array.isArray(candidate.messages)
        ? candidate.messages.filter(isMsg)
        : [];
      if (!candidate.id || messages.length === 0) return null;

      const updatedAt =
        typeof candidate.updatedAt === "number" ? candidate.updatedAt : Date.now();

      return {
        id: candidate.id,
        title:
          typeof candidate.title === "string" && candidate.title.trim()
            ? candidate.title
            : makeTitle(messages[0]?.content ?? "Yeni söhbət"),
        messages,
        createdAt:
          typeof candidate.createdAt === "number"
            ? candidate.createdAt
            : updatedAt,
        updatedAt,
        isPinned: Boolean(candidate.isPinned),
      };
    })
    .filter((session): session is ChatSession => Boolean(session));

  return sortSessions(raw);
};

const upsertSession = (
  sessions: ChatSession[],
  session: ChatSession,
): ChatSession[] => {
  const exists = sessions.some((item) => item.id === session.id);
  const next = exists
    ? sessions.map((item) => (item.id === session.id ? session : item))
    : [session, ...sessions];

  return sortSessions(next);
};

function CodeBlock({
  inline,
  className,
  children,
}: {
  inline?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const raw = String(children ?? "").replace(/\n$/, "");
  if (inline) {
    return (
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">
        {children}
      </code>
    );
  }
  const lang = /language-(\w+)/.exec(className ?? "")?.[1];
  return (
    <div className="not-prose my-3 overflow-hidden rounded-lg border border-border bg-zinc-950 text-zinc-100 shadow-sm">
      <div className="flex items-center justify-between border-b border-white/10 bg-black/40 px-3 py-1.5">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-green-500/80" />
          <span className="ml-2 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            {lang ?? "cmd"}
          </span>
        </div>
        <CopyButton
          getText={() => raw}
          className="text-zinc-300 hover:bg-white/10 hover:text-white"
        />
      </div>
      <pre className="overflow-x-auto px-4 py-3 text-[13px] leading-relaxed">
        <code className="font-mono">{raw}</code>
      </pre>
    </div>
  );
}

function ChatPage() {
  const [userName, setUserName] = useState<string | null>(null);
  const [tempNameInput, setTempNameInput] = useState("");
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<Attachment[]>([]);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Başlıq dəyişdirmə və silmə təsdiqi durumları
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);

  const send = useServerFn(sendChat);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [selectionReply, setSelectionReply] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);
  const [pendingQuote, setPendingQuote] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    try {
      const savedName = localStorage.getItem(USER_NAME_KEY);
      if (savedName) {
        setUserName(savedName);
      }

      const savedSessions = localStorage.getItem(CHAT_SESSIONS_KEY);
      const loadedSessions = savedSessions
        ? normalizeSessions(JSON.parse(savedSessions))
        : [];

      if (loadedSessions.length > 0) {
        setSessions(loadedSessions);
        setActiveChatId(null);
        setMessages([]);
        return;
      }

      const legacy = localStorage.getItem(LEGACY_CHAT_KEY);
      if (legacy) {
        const legacyMessages = (JSON.parse(legacy) as unknown[]).filter(isMsg);
        if (legacyMessages.length > 0) {
          const now = Date.now();
          const legacySession: ChatSession = {
            id: makeChatId(),
            title: makeTitle(legacyMessages[0]?.content ?? "Əvvəlki söhbət"),
            messages: legacyMessages,
            createdAt: now,
            updatedAt: now,
            isPinned: false,
          };
          setSessions([legacySession]);
          setActiveChatId(null);
          setMessages([]);
        }
      }
    } catch {
      // ignore
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(CHAT_SESSIONS_KEY, JSON.stringify(sessions));
      if (activeChatId) {
        localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId);
      } else {
        localStorage.removeItem(ACTIVE_CHAT_KEY);
      }
    } catch {
      // ignore
    }
  }, [activeChatId, hydrated, sessions]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, loading]);

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tempNameInput.trim();
    if (!trimmed) return;
    setUserName(trimmed);
    localStorage.setItem(USER_NAME_KEY, trimmed);
    localStorage.setItem("chat_visitor_id", `user_${trimmed.toLowerCase().replace(/\s+/g, '_')}`);
  };

  const handleLogout = () => {
    setUserName(null);
    setTempNameInput("");
    localStorage.removeItem(USER_NAME_KEY);
  };

  const togglePinChat = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setSessions((prev) =>
      sortSessions(
        prev.map((s) => (s.id === id ? { ...s, isPinned: !s.isPinned } : s)),
      ),
    );
  };

  const confirmDeleteChat = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingChatId(id);
  };

  const executeDeleteChat = (id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeChatId === id) {
      setActiveChatId(null);
      setMessages([]);
    }
    setDeletingChatId(null);
  };

  const cancelDeleteChat = () => {
    setDeletingChatId(null);
  };

  const startRename = (e: React.MouseEvent, session: ChatSession) => {
    e.stopPropagation();
    setEditingChatId(session.id);
    setEditingTitle(session.title);
  };

  const saveRename = (e: React.MouseEvent | React.FormEvent, id: string) => {
    e.stopPropagation();
    e.preventDefault();
    if (!editingTitle.trim()) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, title: editingTitle.trim() } : s)),
    );
    setEditingChatId(null);
  };

  const selectChat = (session: ChatSession) => {
    if (loading || editingChatId === session.id) return;
    setActiveChatId(session.id);
    setMessages(session.messages);
    setError(null);
  };

  const startNewChat = () => {
    if (loading) return;
    setActiveChatId(null);
    setMessages([]);
    setInput("");
    setError(null);
    setPendingAttachments([]);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const next: Attachment[] = [];
    for (const file of Array.from(files)) {
      if (pendingAttachments.length + next.length >= MAX_ATTACHMENTS) {
        setError(`Maksimum ${MAX_ATTACHMENTS} fayl əlavə edə bilərsən.`);
        break;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" 5 MB-dan böyükdür.`);
        continue;
      }
      try {
        if (file.type.startsWith("image/")) {
          const data = await readFileAsDataURL(file);
          next.push({ kind: "image", name: file.name, mimeType: file.type, data });
        } else {
          let extracted: { text: string; label: string } | null = null;
          try {
            extracted = await extractOfficeOrPdf(file);
          } catch (err) {
            setError(
              err instanceof Error
                ? `"${file.name}": ${err.message}`
                : `"${file.name}" oxuna bilmədi.`,
            );
            continue;
          }
          if (extracted) {
            next.push({
              kind: "text",
              name: `${file.name} (${extracted.label})`,
              mimeType: file.type || "application/octet-stream",
              data: extracted.text,
            });
          } else if (isLikelyTextFile(file)) {
            const data = await readFileAsText(file);
            next.push({
              kind: "text",
              name: file.name,
              mimeType: file.type || "text/plain",
              data,
            });
          } else {
            setError(
              `"${file.name}" dəstəklənmir. Şəkil, PDF, Word, Excel, PowerPoint və ya mətn faylı göndər.`,
            );
          }
        }
      } catch {
        setError(`"${file.name}" oxuna bilmədi.`);
      }
    }
    if (next.length > 0) {
      setPendingAttachments((prev) => [...prev, ...next]);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeAttachment = (index: number) => {
    setPendingAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSend = async () => {
    const text = input.trim();
    if ((!text && pendingAttachments.length === 0) || loading) return;
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    const now = Date.now();
    const chatId = activeChatId ?? makeChatId();
    const existingSession = sessions.find((chat) => chat.id === chatId);
    const quotedBlock = pendingQuote
      ? pendingQuote
          .split("\n")
          .map((l) => `> ${l}`)
          .join("\n")
      : "";
    const finalText = quotedBlock ? `${quotedBlock}\n\n${text}` : text;
    const userMsg: Msg = {
      role: "user",
      content: finalText,
      ...(pendingAttachments.length > 0
        ? { attachments: pendingAttachments }
        : {}),
    };
    const next: Msg[] = [...messages, userMsg];
    const pendingSession: ChatSession = {
      id: chatId,
      title:
        existingSession?.title ??
        makeTitle(text || pendingAttachments[0]?.name || "Yeni söhbət"),
      messages: next,
      createdAt: existingSession?.createdAt ?? now,
      updatedAt: now,
      isPinned: existingSession?.isPinned ?? false,
    };

    setActiveChatId(chatId);
    setMessages(next);
    setSessions((current) => upsertSession(current, pendingSession));
    setInput("");
    setPendingAttachments([]);
    setPendingQuote(null);
    setLoading(true);
    try {
      let visitorId = localStorage.getItem("chat_visitor_id");
      if (!visitorId) {
        visitorId = 'user_' + Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
        localStorage.setItem("chat_visitor_id", visitorId);
      }

      const res = await send({ 
        data: { 
          messages: next, 
          visitorId 
        }, 
        signal: controller.signal 
      });

      if (controller.signal.aborted) return;
      const finalMessages: Msg[] = [
        ...next,
        { role: "assistant", content: res.content },
      ];
      const finalSession: ChatSession = {
        ...pendingSession,
        messages: finalMessages,
        updatedAt: Date.now(),
      };
      setMessages(finalMessages);
      setSessions((current) => upsertSession(current, finalSession));
    } catch (e) {
      if (controller.signal.aborted) {
        setError(null);
        return;
      }
      setError(e instanceof Error ? e.message : "Naməlum xəta");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  };

  const handleReply = (msg: Msg) => {
    let quoted = "";
    if (typeof window !== "undefined") {
      const sel = window.getSelection()?.toString().trim();
      if (sel) quoted = sel;
    }
    if (!quoted) quoted = msg.content.slice(0, 280);
    insertQuote(quoted);
  };

  const insertQuote = (text: string) => {
    setPendingQuote(text);
    inputRef.current?.focus();
  };

  useEffect(() => {
    const handleSelection = () => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? "";
      if (!text || !sel || sel.rangeCount === 0) {
        setSelectionReply(null);
        return;
      }
      const anchor = sel.anchorNode;
      const node =
        anchor?.nodeType === Node.ELEMENT_NODE
          ? (anchor as Element)
          : anchor?.parentElement ?? null;
      if (!node || !node.closest("[data-assistant-msg]")) {
        setSelectionReply(null);
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setSelectionReply({
        text,
        x: rect.left + rect.width / 2,
        y: rect.top - 8,
      });
    };

    const handleScroll = () => {
      if (selectionReply) setSelectionReply(null);
    };

    document.addEventListener("mouseup", handleSelection);
    document.addEventListener("keyup", handleSelection);
    window.addEventListener("scroll", handleScroll, true);

    return () => {
      document.removeEventListener("mouseup", handleSelection);
      document.removeEventListener("keyup", handleSelection);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [selectionReply]);

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const sessionToDelete = sessions.find((s) => s.id === deletingChatId);

  // Əgər istifadəçi adı daxil edilməyibsə, qeydiyyat/giriş pəncərəsini göstər
  if (!userName) {
    return (
      <div className="flex h-screen items-center justify-center bg-background p-4 text-foreground">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-2xl animate-in fade-in-50 zoom-in-95">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/15 text-primary ring-1 ring-primary/40 mb-4">
              <User className="h-8 w-8" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Xoş gəlmisiniz!</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Söhbətə başlamaq və tarixçənizi saxlamaq üçün adınızı daxil edin.
            </p>
          </div>

          <form onSubmit={handleLoginSubmit} className="mt-6 flex flex-col gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Adınız
              </label>
              <input
                type="text"
                value={tempNameInput}
                onChange={(e) => setTempNameInput(e.target.value)}
                placeholder="Məsələn: Elnur"
                className="w-full rounded-xl border border-border bg-input px-4 py-3 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary"
                autoFocus
              />
            </div>
            <Button
              type="submit"
              disabled={!tempNameInput.trim()}
              className="w-full py-3 text-sm font-semibold"
            >
              Daxil ol
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-background text-foreground md:flex-row">
      {/* Selection Cavabla Float Button */}
      {selectionReply && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            insertQuote(selectionReply.text);
            window.getSelection()?.removeAllRanges();
            setSelectionReply(null);
          }}
          style={{
            position: "fixed",
            left: selectionReply.x,
            top: selectionReply.y,
            transform: "translate(-50%, -100%)",
          }}
          className="z-50 inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground shadow-lg ring-1 ring-primary/40 hover:brightness-110"
        >
          <Reply className="h-3 w-3" />
          Cavabla
        </button>
      )}

      {/* Şəkil Modal - Lightbox */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in-0"
          onClick={() => setPreviewImage(null)}
        >
          <div className="relative max-h-[90vh] max-w-[90vw]">
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute -top-10 right-0 rounded-full bg-white/20 p-2 text-white hover:bg-white/40 transition"
              aria-label="Bağla"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={previewImage}
              alt="Böyütülmüş şəkil"
              className="max-h-[85vh] max-w-[85vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* Silmə Təsdiq Modalı (Ekranın Mərkəzində Böyük) */}
      {deletingChatId && sessionToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in-0"
          onClick={cancelDeleteChat}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive ring-1 ring-destructive/30">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-semibold text-foreground">
                  Söhbəti silmək istəyirsiniz?
                </h3>
                <p className="mt-1 text-sm text-muted-foreground line-clamp-1">
                  "{sessionToDelete.title}"
                </p>
              </div>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">
              Bu əməliyyat geri qaytarılmır. Söhbət tarixçəsi tamamilə silinəcək.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <Button
                variant="outline"
                onClick={cancelDeleteChat}
                className="px-4"
              >
                Yox, saxla
              </Button>
              <Button
                variant="destructive"
                onClick={() => executeDeleteChat(sessionToDelete.id)}
                className="px-5"
              >
                Bəli, sil
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Sidebar - Tarixçə */}
      <aside className="flex max-h-48 flex-col border-b border-border bg-card/35 p-3 backdrop-blur md:max-h-none md:w-72 md:border-b-0 md:border-r">
        {/* İstifadəçi Məlumatı Paneli */}
        <div className="mb-3 flex items-center justify-between rounded-xl border border-border/60 bg-card/60 px-3 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/20 text-primary font-bold text-xs">
              {userName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-foreground">
                {userName}
              </p>
              <p className="text-[10px] text-muted-foreground">Aktiv sessiya</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleLogout}
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
            title="Çıxış et"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>

        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <History className="h-4 w-4 text-primary" />
            Tarixçə
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={startNewChat}
            disabled={loading}
            aria-label="Yeni söhbət"
            className="h-9 w-9"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {sessions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
              Hələ söhbət yoxdur
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {sessions.map((session) => (
                <div
                  key={session.id}
                  onClick={() => selectChat(session)}
                  className={`group relative flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 transition hover:bg-muted/60 ${
                    session.id === activeChatId
                      ? "bg-primary/15 text-foreground ring-1 ring-primary/35"
                      : "text-muted-foreground"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2 pr-2">
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      {editingChatId === session.id ? (
                        <form
                          onSubmit={(e) => saveRename(e, session.id)}
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            className="w-full rounded bg-background px-1.5 py-0.5 text-xs text-foreground ring-1 ring-primary focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="submit"
                            className="rounded p-1 hover:bg-muted text-primary"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <p className="truncate text-sm font-medium">
                            {session.title}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {formatChatDate(session.updatedAt)} ·{" "}
                            {session.messages.length} mesaj
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Pin, Edit və Delete Butonları */}
                  {editingChatId !== session.id && (
                    <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => startRename(e, session)}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Adı dəyiş"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => togglePinChat(e, session.id)}
                        className={`rounded p-1 transition ${
                          session.isPinned
                            ? "text-primary opacity-100"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                        title={session.isPinned ? "Sancını qaldır" : "Sancaqlayaraq başa ver"}
                      >
                        <Pin
                          className={`h-3.5 w-3.5 ${session.isPinned ? "fill-primary" : ""}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => confirmDeleteChat(e, session.id)}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/20 hover:text-destructive transition"
                        title="Söhbəti sil"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {session.isPinned && editingChatId !== session.id && (
                    <Pin className="h-3.5 w-3.5 fill-primary text-primary opacity-100 group-hover:hidden" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Chat Area */}
      <main className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-border bg-card/50 px-6 py-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 ring-1 ring-primary/40">
              <Sparkles className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">
                Suni İntelekt
              </h1>
              <p className="text-xs text-muted-foreground">
                Salam, <span className="font-medium text-foreground">{userName}</span> · Azad rejim
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={startNewChat}
            disabled={loading}
            className="text-muted-foreground hover:text-foreground"
          >
            <Plus className="mr-2 h-4 w-4" /> Yeni söhbət
          </Button>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {messages.length === 0 && (
              <div className="mt-16 text-center">
                <h2 className="text-3xl font-bold tracking-tight">
                  Salam, {userName} 👋 Nə soruşmaq istəyirsən?
                </h2>
                <p className="mt-3 text-muted-foreground">
                  İstənilən sualını ver — açıq və birbaşa cavab alacaqsan.
                </p>
              </div>
            )}

            {messages.map((m, i) => (
              <div
                key={`${m.role}-${i}`}
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-card-foreground ring-1 ring-border"
                  }`}
                >
                  {/* Attachments */}
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {m.attachments.map((att, ai) =>
                        att.kind === "image" ? (
                          <button
                            key={ai}
                            type="button"
                            onClick={() => setPreviewImage(att.data)}
                            className="group relative overflow-hidden rounded-xl border border-border/50 transition hover:opacity-95"
                          >
                            <img
                              src={att.data}
                              alt={att.name ?? "şəkil"}
                              className="max-h-56 max-w-xs rounded-xl object-cover"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                              <span className="inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-xs text-white">
                                <Maximize2 className="h-3 w-3" /> Böyüt
                              </span>
                            </div>
                          </button>
                        ) : (
                          <div
                            key={ai}
                            className="flex items-center gap-2 rounded-lg border border-border/40 bg-background/40 px-3 py-1.5 text-xs font-medium"
                          >
                            <Paperclip className="h-3.5 w-3.5 text-primary" />
                            <span>{att.name ?? "fayl"}</span>
                          </div>
                        ),
                      )}
                    </div>
                  )}

                  {m.role === "assistant" ? (
                    <>
                      <div
                        data-assistant-msg
                        className="prose prose-sm prose-invert max-w-none"
                      >
                        <ReactMarkdown
                          components={{
                            strong: ({ node, ...props }) => (
                              <strong
                                className="text-[1.08em] font-extrabold text-foreground"
                                {...props}
                              />
                            ),
                            code: CodeBlock,
                            pre: ({ children }) => <>{children}</>,
                          }}
                        >
                          {m.content}
                        </ReactMarkdown>
                      </div>
                      <div className="mt-2 flex justify-end gap-1">
                        <CopyButton
                          getText={() => m.content}
                          className="text-muted-foreground hover:bg-muted hover:text-foreground"
                        />
                        <button
                          type="button"
                          onClick={() => handleReply(m)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
                        >
                          <Reply className="h-3 w-3" />
                          Cavabla
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="whitespace-pre-wrap">{m.content}</p>
                      <div className="mt-2 flex justify-end">
                        <CopyButton
                          getText={() => m.content}
                          className="text-primary-foreground/80 hover:bg-white/10 hover:text-primary-foreground"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-card px-4 py-3 ring-1 ring-border">
                  <div className="flex gap-1">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-primary [animation-delay:-0.3s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-primary [animation-delay:-0.15s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-primary" />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Input Area */}
        <div className="border-t border-border bg-card/50 px-4 py-4 backdrop-blur">
          <div className="mx-auto max-w-3xl">
            {pendingQuote && (
              <div className="mb-2 flex items-start gap-2 rounded-lg border-l-4 border-primary bg-muted/40 px-3 py-2 text-xs">
                <Reply className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                <p className="flex-1 whitespace-pre-wrap text-muted-foreground line-clamp-3">
                  {pendingQuote}
                </p>
                <button
                  type="button"
                  onClick={() => setPendingQuote(null)}
                  className="rounded p-0.5 hover:bg-destructive/20"
                  aria-label="Sitatı sil"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {pendingAttachments.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {pendingAttachments.map((att, i) => (
                  <div
                    key={i}
                    className="group relative flex items-center gap-2 rounded-xl border border-border bg-card p-1.5 pr-3 shadow-sm transition hover:border-primary/50"
                  >
                    {att.kind === "image" ? (
                      <div className="relative h-11 w-11 overflow-hidden rounded-lg border border-border/50">
                        <img
                          src={att.data}
                          alt={att.name ?? ""}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Paperclip className="h-5 w-5" />
                      </div>
                    )}
                    <div className="flex min-w-0 max-w-[140px] flex-col">
                      <span className="truncate text-xs font-medium text-foreground">
                        {att.name ?? (att.kind === "image" ? "Şəkil" : "Fayl")}
                      </span>
                      <span className="text-[10px] uppercase text-muted-foreground">
                        {att.kind}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAttachment(i)}
                      className="ml-1 rounded-full p-1 text-muted-foreground transition hover:bg-destructive/15 hover:text-destructive"
                      aria-label="Sil"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,text/*,.pdf,.doc,.docx,.xls,.xlsx,.xlsm,.ppt,.pptx,.json,.csv,.md,.txt,.xml,.yaml,.yml,.log"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <Button
                variant="outline"
                size="icon"
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading}
                aria-label="Fayl əlavə et"
                className="h-12 w-12 shrink-0"
              >
                <ImageIcon className="h-4 w-4" />
              </Button>
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKey}
                ref={inputRef}
                placeholder="Sualını yaz və ya şəkil/fayl əlavə et... (Enter göndər)"
                rows={1}
                className="min-h-[48px] resize-none bg-input"
              />
              {loading ? (
                <Button
                  onClick={handleStop}
                  size="lg"
                  variant="destructive"
                  className="h-12"
                  aria-label="Dayandır"
                >
                  <Square className="h-4 w-4 fill-current" />
                </Button>
              ) : (
                <Button
                  onClick={handleSend}
                  disabled={!input.trim() && pendingAttachments.length === 0}
                  size="lg"
                  className="h-12"
                >
                  <Send className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-muted-foreground">
            AI səhv edə bilər. Vacib məlumatları yoxla.
          </p>
        </div>
      </main>
    </div>
  );
}