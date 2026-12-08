export async function sendMessage(message: string, imageBase64?: string | null) {
  // 1. Mətn obyektini hazırlayırıq
  const contentArray: any[] = [
    {
      type: "text",
      text: message || "Bu şəkli analiz et."
    }
  ];

  // 2. Əgər şəkil (Base64) verilibsə, massivə əlavə edirik
  if (imageBase64) {
    contentArray.push({
      type: "image_url",
      image_url: {
        url: imageBase64 // "data:image/png;base64,..." şəklində gəlməlidir
      }
    });
  }

  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${import.meta.env.VITE_OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "qwen/qwen-2.5-vl-72b-instruct:free", // Vision (görmə) dəstəyi olan model
        messages: [
          {
            role: "user",
            content: contentArray, // String əvəzinə obyekt massivi göndəririk
          },
        ],
      }),
    }
  );

  const data = await response.json();

  if (!data.choices || !data.choices[0]) {
    console.error("OpenRouter API Xətası:", data);
    throw new Error(data.error?.message || "Modeldən cavab alınmadı.");
  }

  return data.choices[0].message.content;
}