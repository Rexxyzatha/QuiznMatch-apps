// Endpoint Serverless Function (Vercel / Node.js)
const MODEL_FALLBACKS = [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite'
];

function isTransientDemandError(status, message = '') {
    const msg = String(message).toLowerCase();
    return (
        status === 429 ||
        status === 503 ||
        msg.includes('high demand') ||
        msg.includes('overloaded') ||
        msg.includes('temporarily unavailable') ||
        msg.includes('resource exhausted')
    );
}

export default async function handler(req, res) {
    // Hanya izinkan method POST
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    try {
        const { promptText, count, difficulty } = req.body || {};
        const apiKey = process.env.GEMINI_API_KEY;

        if (!apiKey) {
            return res.status(500).json({ error: 'GEMINI_API_KEY belum dikonfigurasi di server.' });
        }

        if (!promptText) {
            return res.status(400).json({ error: 'Prompt topik soal wajib diisi.' });
        }

        const systemPrompt = `Anda adalah generator kuis profesional. Buatlah ${count || 5} soal pilihan ganda berdasar instruksi berikut: "${promptText}". Tingkat kesulitan: ${difficulty || 'Sedang'}.

Keluarkan HANYA JSON murni tanpa markdown triple backticks (tanpa \`\`\`json) dengan format JSON berikut:
{
  "title": "Judul Kuis Singkat",
  "category": "KATEGORI",
  "description": "Deskripsi singkat kuis",
  "questions": [
    {
      "q": "Pertanyaan?",
      "options": ["Opsi A", "Opsi B", "Opsi C", "Opsi D"],
      "answer": 0
    }
  ]
}`;

        let lastErrorMessage = 'Server Gemini sedang sibuk. Silakan coba lagi sebentar.';
        let data = null;

        for (const model of MODEL_FALLBACKS) {
            const response = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: systemPrompt }] }],
                        generationConfig: { responseMimeType: 'application/json' }
                    })
                }
            );

            const body = await response.json();

            if (!response.ok || body.error) {
                const errMsg = body?.error?.message || `HTTP ${response.status}`;
                lastErrorMessage = errMsg;
                if (isTransientDemandError(response.status, errMsg)) {
                    continue;
                }
                return res.status(400).json({ error: errMsg });
            }

            if (body?.candidates?.[0]?.content?.parts?.[0]?.text) {
                data = body;
                break;
            }
        }

        if (!data) {
            return res.status(503).json({
                error: `Server AI sedang padat (${lastErrorMessage}). Coba klik Generate Kuis sekali lagi dalam beberapa detik.`
            });
        }

        let rawText = data.candidates[0].content.parts[0].text.trim();
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            rawText = jsonMatch[0];
        }

        const quizData = JSON.parse(rawText);
        return res.status(200).json(quizData);

    } catch (error) {
        console.error('Server Proxy Error:', error);
        return res.status(500).json({ error: 'Gagal memproses pembuatan kuis di server.' });
    }
}
