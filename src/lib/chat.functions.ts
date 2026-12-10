
import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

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

const ACTIVE_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free";

export const getChatHistory = createServerFn({
  method: "POST",
}).handler(async ({ data }) => {
  try {
    const { visitorId } = data as { visitorId?: string };

    if (!visitorId) return { messages: [] };

    const { data: rows, error } = await (supabaseAdmin as any)
      .from("chat_logs")
      .select("user_message, ai_response, created_at")
      .eq("visitor_id", visitorId)
      .eq("status", "SUCCESS")
      .order("created_at", { ascending: true });

    if (error) throw error;

    const messages: Msg[] = [];

    for (const row of rows || []) {
      if (row.user_message && row.user_message !== "N/A") {
        messages.push({
          role: "user",
          content: row.user_message,
        });
      }

      if (row.ai_response) {
        messages.push({
          role: "assistant",
          content: row.ai_response,
        });
      }
    }

    return { messages };
  } catch (error) {
    console.error("Supabase tarixçə xətası:", error);
    return { messages: [] };
  }
});

export const sendChat = createServerFn({
  method: "POST",
}).handler(async ({ data, request }) => {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");

  let clientIp = "127.0.0.1";

  if (forwardedFor) {
    clientIp = forwardedFor.split(",")[0].trim();
  } else if (realIp) {
    clientIp = realIp;
  }

  if (clientIp === "::1" || clientIp === "::ffff:127.0.0.1") {
    clientIp = "127.0.0.1";
  } else if (clientIp.startsWith("::ffff:")) {
    clientIp = clientIp.replace("::ffff:", "");
  }

  const userAgent = request.headers.get("user-agent") || "unknown";

  try {
    const { messages, visitorId } = data as {
      messages: Msg[];
      visitorId?: string;
    };

    const currentVisitorId = visitorId || "anonymous";

    const lastUserMsg = messages.filter((m) => m.role === "user").pop();
    const userContent = lastUserMsg?.content || "";

    const attachmentsMeta =
      lastUserMsg?.attachments?.map((a) => ({
        kind: a.kind,
        name: a.name || "adsiz",
        mimeType: a.mimeType,
      })) || [];

    const apiKey =
      process.env.OPENROUTER_API_KEY ||
      process.env.VITE_OPENROUTER_API_KEY;

    if (!apiKey) {
      const errorMessage = "OpenRouter API Key tapılmadı.";

      console.error(errorMessage);

      await saveLogToDb({
        clientIp,
        userAgent,
        visitorId: currentVisitorId,
        userMessage: userContent,
        attachmentsInfo: attachmentsMeta,
        aiResponse: errorMessage,
        modelName: ACTIVE_MODEL,
        status: "ERROR_NO_API_KEY",
      });

      return { content: errorMessage };
    }

    const formattedMessages = messages.map((msg) => {
      if (msg.role === "assistant") {
        return {
          role: msg.role,
          content: msg.content || "",
        };
      }

      const contentParts: any[] = [];
      let textContent = msg.content || "";

      if (msg.attachments?.length) {
        for (const file of msg.attachments) {
          if (file.kind === "text") {
            let decodedContent = file.data;

            if (file.data.includes(";base64,")) {
              try {
                const base64Data = file.data.split(";base64,").pop() || "";
                const binary = atob(base64Data);
                const bytes = Uint8Array.from(
                  binary,
                  (char) => char.charCodeAt(0)
                );
                decodedContent = new TextDecoder().decode(bytes);
              } catch {
                decodedContent = file.data;
              }
            }

            textContent += `\n\n===== FAYL: ${file.name || "Sənəd"} =====\n${decodedContent}\n===== FAYL SONU =====\n`;
          }
        }
      }

      if (textContent) {
        contentParts.push({
          type: "text",
          text: textContent,
        });
      }

      if (msg.attachments?.length) {
        for (const file of msg.attachments) {
          if (file.kind === "image" && file.data) {
            contentParts.push({
              type: "image_url",
              image_url: {
                url: file.data,
              },
            });
          }
        }
      }

      return {
        role: msg.role,
        content:
          contentParts.length === 1 && contentParts[0].type === "text"
            ? contentParts[0].text
            : contentParts,
      };
    });

    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://tanstack-start-app.userrhmli.workers.dev",
          "X-Title": "AI Chat",
        },
        body: JSON.stringify({
          model: ACTIVE_MODEL,
          messages: [
            {
              role: "system",
              content:
                "Sən Azərbaycan dilində danışan AI assistantsan. İstifadəçinin göndərdiyi faylları və şəkilləri diqqətlə təhlil et və onların məzmununa əsasən dəqiq cavab ver.",
            },
            ...formattedMessages,
          ],
          temperature: 0.7,
          max_tokens: 2000,
        }),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      const errorMsg = `API Xətası (${response.status}):\n${result?.error?.message || JSON.stringify(result, null, 2)}`;

      console.error("OpenRouter API Xətası:", result);

      await saveLogToDb({
        clientIp,
        userAgent,
        visitorId: currentVisitorId,
        userMessage: userContent,
        attachmentsInfo: attachmentsMeta,
        aiResponse: errorMsg,
        modelName: ACTIVE_MODEL,
        status: "API_ERROR",
      });

      return { content: errorMsg };
    }

    const aiContent =
      result?.choices?.[0]?.message?.content || "Cavab alınmadı.";

    await saveLogToDb({
      clientIp,
      userAgent,
      visitorId: currentVisitorId,
      userMessage: userContent,
      attachmentsInfo: attachmentsMeta,
      aiResponse: aiContent,
      modelName: ACTIVE_MODEL,
      status: "SUCCESS",
    });

    return { content: aiContent };
  } catch (error: any) {
    console.error("Server Xətası:", error);

    const errorMessage = `Server xətası: ${error?.message || "Naməlum xəta"}`;

    await saveLogToDb({
      clientIp,
      userAgent,
      visitorId: "anonymous",
      userMessage: "N/A",
      attachmentsInfo: [],
      aiResponse: errorMessage,
      modelName: ACTIVE_MODEL,
      status: "SERVER_ERROR",
    });

    return { content: errorMessage };
  }
});

async function saveLogToDb({
  clientIp,
  userAgent,
  visitorId,
  userMessage,
  attachmentsInfo,
  aiResponse,
  modelName,
  status,
}: {
  clientIp: string;
  userAgent: string;
  visitorId: string;
  userMessage: string;
  attachmentsInfo: any[];
  aiResponse: string;
  modelName: string;
  status: string;
}) {
  try {
    const { error } = await (supabaseAdmin as any)
      .from("chat_logs")
      .insert({
        user_ip: clientIp,
        user_agent: userAgent,
        visitor_id: visitorId,
        user_message: userMessage,
        attachments_info: attachmentsInfo,
        ai_response: aiResponse,
        model_name: modelName,
        status,
      });

    if (error) {
      console.error("Supabase loglama xətası:", error);
    }
  } catch (dbError) {
    console.error("Supabase bağlantı xətası:", dbError);
  }
}
