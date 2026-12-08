import { createServerFn } from "@tanstack/react-start";
import { Pool } from "pg";

type Attachment = {
  kind: "image" | "text";
  name?: string;
  mimeType?: string;
  data: string; // Base64 Data URL
};

type Msg = {
  role: "user" | "assistant";
  content: string;
  attachments?: Attachment[];
};

// 📌 İstədiyiniz modeli buradan rahatlıqla dəyişə bilərsiniz
const ACTIVE_MODEL = "nvidia/nemotron-3.5-super-vl:free"; 

// PostgreSQL Bağlantı Hovuzu (Pool)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 3000,
  idleTimeoutMillis: 30000,
  max: 10,
});

// 1. İstifadəçinin əvvəlki söhbət tarixçəsini bazadan oxuyan funksiya
export const getChatHistory = createServerFn({
  method: "POST",
}).handler(async ({ data }) => {
  try {
    const { visitorId } = data as { visitorId?: string };
    if (!visitorId) return { messages: [] };

    const query = `
      SELECT user_message, ai_response, created_at 
      FROM chat_logs 
      WHERE visitor_id = $1 AND status = 'SUCCESS'
      ORDER BY created_at ASC
    `;
    const result = await pool.query(query, [visitorId]);

    const messages: Msg[] = [];
    for (const row of result.rows) {
      if (row.user_message && row.user_message !== "N/A") {
        messages.push({ role: "user", content: row.user_message });
      }
      if (row.ai_response) {
        messages.push({ role: "assistant", content: row.ai_response });
      }
    }

    return { messages };
  } catch (error) {
    console.error("Tarixçəni oxumaq xətası:", error);
    return { messages: [] };
  }
});

// 2. Mesaj göndərən və cavab alan əsas funksiya
export const sendChat = createServerFn({
  method: "POST",
}).handler(async ({ data, request }) => {
  // IP ünvanını təyin edirik
  const forwardedFor = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const socketRemoteAddress = (request as any).socket?.remoteAddress || (request as any).info?.remoteAddress;

  let clientIp = "127.0.0.1";
  if (forwardedFor) {
    clientIp = forwardedFor.split(",")[0].trim();
  } else if (realIp) {
    clientIp = realIp;
  } else if (socketRemoteAddress) {
    clientIp = socketRemoteAddress;
  }

  if (clientIp === "::1" || clientIp === "::ffff:127.0.0.1") {
    clientIp = "127.0.0.1";
  } else if (clientIp?.startsWith("::ffff:")) {
    clientIp = clientIp.replace("::ffff:", "");
  }

  const userAgent = request.headers.get("user-agent") || "unknown";

  try {
    const { messages, visitorId } = data as { 
      messages: Msg[]; 
      visitorId?: string 
    };
    
    const currentVisitorId = visitorId || "anonymous";

    // Son istifadəçi mesajı və qoşulmuş fayllar barədə məlumat
    const lastUserMsg = messages.filter((m) => m.role === "user").pop();
    const userContent = lastUserMsg?.content || "";
    const attachmentsMeta =
      lastUserMsg?.attachments?.map((a) => ({
        kind: a.kind,
        name: a.name || "adsiz",
        mimeType: a.mimeType,
      })) || [];

    // API Açarını yoxlayırıq
    const apiKey =
      process.env.VITE_OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY;

    if (!apiKey) {
      console.error("OpenRouter API Key tapılmadı.");

      saveLogToDb({
        clientIp,
        userAgent,
        visitorId: currentVisitorId,
        userMessage: userContent,
        attachmentsInfo: attachmentsMeta,
        aiResponse: "API key (.env) tapılmadı.",
        modelName: ACTIVE_MODEL,
        status: "ERROR_NO_API_KEY",
      }).catch((err) => console.error("Log hatası:", err));

      return {
        content: "API key (.env) tapılmadı.",
      };
    }

    // Mesajları OpenRouter Vision formatına uyğunlaşdırırıq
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
                decodedContent = Buffer.from(base64Data, "base64").toString("utf-8");
              } catch (e) {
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
          "HTTP-Referer": "http://localhost:3000",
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

      saveLogToDb({
        clientIp,
        userAgent,
        visitorId: currentVisitorId,
        userMessage: userContent,
        attachmentsInfo: attachmentsMeta,
        aiResponse: errorMsg,
        modelName: ACTIVE_MODEL,
        status: "API_ERROR",
      }).catch((err) => console.error("Log hatası:", err));

      return { content: errorMsg };
    }

    const aiContent =
      result?.choices?.[0]?.message?.content || "Cavab alınmadı.";

    saveLogToDb({
      clientIp,
      userAgent,
      visitorId: currentVisitorId,
      userMessage: userContent,
      attachmentsInfo: attachmentsMeta,
      aiResponse: aiContent,
      modelName: ACTIVE_MODEL,
      status: "SUCCESS",
    }).catch((err) => console.error("Log hatası:", err));

    return { content: aiContent };
  } catch (error: any) {
    console.error("Server Xətası:", error);

    saveLogToDb({
      clientIp,
      userAgent,
      visitorId: "anonymous",
      userMessage: "N/A",
      attachmentsInfo: [],
      aiResponse: `Server xətası: ${error?.message || "Naməlum xəta"}`,
      modelName: ACTIVE_MODEL,
      status: "SERVER_ERROR",
    }).catch((err) => console.error("Log hatası:", err));

    return {
      content: `Server xətası: ${error?.message || "Naməlum xəta"}`,
    };
  }
});

// PostgreSQL-ə log yazan köməkçi funksiya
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
    const query = `
      INSERT INTO chat_logs (user_ip, user_agent, visitor_id, user_message, attachments_info, ai_response, model_name, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `;
    const values = [
      clientIp,
      userAgent,
      visitorId,
      userMessage,
      JSON.stringify(attachmentsInfo),
      aiResponse,
      modelName,
      status,
    ];
    await pool.query(query, values);
  } catch (dbError) {
    console.error("PostgreSQL Loglama Xətası:", dbError);
  }
}