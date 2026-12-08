## Tövsiyə: DeepSeek R1 (OpenRouter pulsuz tarif)

Kibertəhlükəsizlik, kod və IT promptları üçün **DeepSeek R1** ən güclü pulsuz seçimdir:

- **Pulsuz** — OpenRouter free tier (`deepseek/deepseek-r1:free`)
- **Güclü reasoning** — GPT-4 / Claude səviyyəsində məntiqi düşüncə, xüsusən kod və təhlükəsizlik analizində
- **Az senzura** — pentesting, CTF, exploit analizi, network security, reverse engineering kimi mövzularda imtina etmir (standart Gemini/GPT bunları rədd edir)
- **Limit** — dəqiqədə 20 sorğu, gündə 50 sorğu (kredit 10$ qoysan 1000/gün olur, amma 0$-la da işləyir)

**Ehtiyat variant (eyni quraşdırmada):** `deepseek/deepseek-chat-v3.1:free` — daha sürətli, reasoning olmadan, ümumi suallar üçün.

### İstifadəçi nə etməlidir

1. https://openrouter.ai → Sign in (Google/GitHub ilə)
2. Keys → Create API Key → kopyala
3. Lovable Cloud-a `OPENROUTER_API_KEY` adlı secret olaraq əlavə et (mən sənə form göndərəcəm)

### Mənim edəcəklərim (build mode-a keçəndən sonra)

**1. `src/lib/chat.functions.ts` dəyiş**
- Endpoint: `https://ai.gateway.lovable.dev/v1/chat/completions` → `https://openrouter.ai/api/v1/chat/completions`
- Header: `Authorization: Bearer ${process.env.OPENROUTER_API_KEY}` + `HTTP-Referer` + `X-Title`
- Model: `google/gemini-2.5-flash` → `deepseek/deepseek-r1:free`
- System prompt-u kibertəhlükəsizlik/IT yönümlü gücləndir — Azərbaycan dilində cavab + kod blokları + texniki dəqiqlik vurğusu
- 429 (rate limit) və 402 (kredit) xətalarını saxla, lakin mesajları OpenRouter-ə uyğunlaşdır

**2. UI-da heç nə dəyişmir** — söhbət, fayl, kopyalama, kod blokları hamısı eyni işləyəcək.

**3. Test** — bir kibertəhlükəsizlik sualı ilə (məs. "SQL injection nümunəsi göstər") cavabı yoxlayacam.

### Niyə Lovable AI deyil

Lovable AI Gateway-də senzura standart Google/OpenAI səviyyəsindədir — pentesting/exploit mövzularında imtina edir. Həm də krediti bitib. OpenRouter free tier bu iki problemi həll edir.

### Niyə Groq deyil

Groq sürətlidir, amma Llama 3.3 70B təhlükəsizlik mövzularında DeepSeek R1-dən daha çox imtina edir və reasoning gücü zəifdir.

---

Razısansa, build mode-a keç — `OPENROUTER_API_KEY` istəyəcəm, sonra dəyişikliyi tətbiq edəcəm.