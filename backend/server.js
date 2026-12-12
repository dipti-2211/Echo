import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { verifyToken } from './middleware/verifyToken.js';
import { auth as firebaseAuth } from './firebaseAdmin.js';
import shareRoutes from './routes/shareRoutes.js';
import { GroqError } from './services/groq.js';
import { completeChat, groqConfigured } from './services/groqClient.js';
import { logTiming, recordTiming } from './utils/timing.js';

const app = express();
const PORT = process.env.PORT || 5001;

const observedPaths = new Set(['/ping', '/api/chat', '/api/health', '/api/generate-title']);
app.use((req, res, next) => {
    const incomingId = req.get('X-Request-Id');
    req.id = /^[a-zA-Z0-9-]{8,80}$/.test(incomingId || '') ? incomingId : randomUUID();
    res.set('X-Request-Id', req.id);

    if (observedPaths.has(req.path)) {
        const startedAt = performance.now();
        res.once('close', () => {
            logTiming('http.request', {
                request_id: req.id,
                method: req.method,
                path: req.path,
                status: res.writableFinished ? res.statusCode : undefined,
                outcome: res.writableFinished ? 'finished' : 'disconnected',
                duration_ms: Math.round(performance.now() - startedAt),
                process_age_ms: Math.round(process.uptime() * 1000),
            });
        });
    }
    next();
});

// Security: Helmet for security headers
app.use(helmet());

// Security: Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per 15 minutes
    message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Wait a moment and retry.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// Middleware
const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'https://echo-ai-chat-bot.vercel.app',
    process.env.FRONTEND_URL // For production
].filter(Boolean);

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or curl)
        if (!origin) return callback(null, true);
        if (!allowedOrigins.includes(origin)) {
            return callback(Object.assign(new Error('Origin is not allowed'), { code: 'ORIGIN_NOT_ALLOWED' }));
        }
        return callback(null, true);
    },
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Server-Timing', 'Retry-After'],
}));
app.use('/api/', limiter);
app.use(express.json({ limit: '1mb' }));

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Server is running',
        timestamp: new Date().toISOString()
    });
});

app.get('/ping', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.append('Server-Timing', `process_age;dur=${Math.round(process.uptime() * 1000)}`);
    res.json({ success: true, service: 'echo', message: 'Pong! Server is awake.' });
});

// Mock AI Service - Simulates AI response with intelligent logic
const mockAIService = async (message, signal) => {
    // Simulate processing delay
    await delay(800 + Math.random() * 1200, undefined, { signal });

    const lowerMsg = message.toLowerCase().trim();
    let response;

    // Math calculations
    if (lowerMsg.match(/^\d+\s*[\+\-\*\/]\s*\d+$/)) {
        try {
            const result = eval(lowerMsg);
            response = `## 🔢 Calculation Result\n\nThe answer is: **${result}**\n\n✅ Calculation: \`${lowerMsg} = ${result}\``;
        } catch (e) {
            response = `## ⚠️ Calculation Error\n\nI couldn't process that calculation. Please check your syntax.`;
        }
    }
    // Greetings
    else if (lowerMsg.match(/^(hi|hello|hey|greetings)/)) {
        const greetings = [
            "## 👋 Hello!\n\nHow can I help you today? Feel free to ask me anything!",
            "## 🌟 Hi there!\n\nWhat would you like to know? I'm here to assist you.",
            "## 👋 Hey!\n\nI'm **Echo**, your AI assistant. What's on your mind?",
            "## 🙌 Greetings!\n\nHow may I assist you today?"
        ];
        response = greetings[Math.floor(Math.random() * greetings.length)];
    }
    // What/Who/How questions
    else if (lowerMsg.startsWith('what') || lowerMsg.startsWith('who') || lowerMsg.startsWith('how')) {
        response = `## 💡 Great Question!\n\nYou asked about: **"${message}"**\n\n⚠️ **Demo Mode Active**\n\nCurrently running in demonstration mode. In a production environment with real AI integration (OpenAI, Groq, etc.), I would provide:\n\n• Detailed, comprehensive answers\n• Step-by-step explanations\n• Relevant examples and use cases\n• Links to additional resources\n\nThis demo showcases the chat interface and user experience! 🚀`;
    }
    // Tell me about
    else if (lowerMsg.includes('tell me about') || lowerMsg.includes('explain')) {
        const topic = message.split(/tell me about|explain/i)[1]?.trim() || 'that topic';
        response = `## 📚 Explanation Request\n\n### Topic: ${topic}\n\n⚠️ **Demo Mode**\n\nI'd love to explain **${topic}** in detail! In production with real AI (OpenAI GPT, Groq, Claude):\n\n**What I would provide:**\n• Clear definition and overview\n• Key concepts broken down step-by-step\n• Practical examples and applications\n• Best practices and tips\n\n✨ This is a demo showing the chat flow and visual formatting capabilities!`;
    }
    // Help request
    else if (lowerMsg.includes('help') || lowerMsg === '?') {
        response = `## 🆘 How Can I Help?\n\n**Demo Mode Active** - Try asking me:\n\n### 🔢 Math Questions\n• Simple calculations: \`2+2\` or \`15*7\`\n\n### 👋 Greetings\n• Say hello: \`Hello\`, \`Hi\`, \`Hey\`\n\n### ❓ Questions\n• Ask: \`What is AI?\` or \`How does X work?\`\n\n### 💻 Code Examples\n• Request: \`Show me a JavaScript function\`\n\n---\n\n✨ **In Production:** Connect to OpenAI, Claude, or Groq API for intelligent, context-aware responses with full AI capabilities!`;
    }
    // Code questions
    else if (lowerMsg.includes('code') || lowerMsg.includes('programming') || lowerMsg.includes('javascript')) {
        response = `## 💻 Code Question Detected!\n\n**Demo Mode Active**\n\nIn a production environment, I would provide:\n\n### What You'd Get:\n✅ Complete, runnable code examples\n✅ Line-by-line explanations\n✅ Best practices and optimization tips\n✅ Error handling patterns\n\n### Example Format:\n\`\`\`javascript\n// I would provide properly formatted code here\nfunction example() {\n  return "Like this!";\n}\n\`\`\`\n\n🚀 **Next Step:** Connect to OpenAI, Claude, or Groq API for real coding assistance!`;
    }
    // Default intelligent response
    else {
        const intelligentResponses = [
            `## 🤔 Interesting Question!\n\nYou mentioned: **"${message}"**\n\n⚠️ **Demo Mode Active**\n\nIn a real AI-powered environment:\n\n• I would analyze your question from multiple angles\n• Provide detailed, context-aware responses\n• Include relevant examples and explanations\n• Structure information with clear headings and formatting\n\n✨ **Connect to a real AI API** (OpenAI/Groq) to unlock full intelligent responses!`,
            `## 💭 About: "${message}"\n\n**Demo Chatbot Response**\n\nThis showcases the chat UI and backend flow.\n\n### In Production:\n• Real-time AI-powered answers\n• Context-aware conversations\n• Structured, professional responses\n• Code examples with syntax highlighting\n\n🚀 Add your AI API key to get intelligent responses!`,
            `## 🎯 "${message}"\n\n**Demo Mode** - That's worth exploring!\n\n### What Real AI Would Provide:\n✅ Thoughtful, accurate answers\n✅ Step-by-step explanations\n✅ Relevant examples and use cases\n✅ Professional markdown formatting\n\n💡 Integrate with GPT-4, Claude, or Groq for production-ready responses!`
        ];
        response = intelligentResponses[Math.floor(Math.random() * intelligentResponses.length)];
    }

    const timestamp = new Date().toLocaleString();

    return {
        message: response,
        metadata: {
            processed_at: timestamp,
            message_length: message.length,
            response_type: 'intelligent_mock'
        }
    };
};

const DEFAULT_SYSTEM_INSTRUCTION = `You are Echo, an intelligent coding assistant. Explain like Google Gemini - clean, conversational text without unnecessary code blocks.

### FORMATTING RULES (Gemini Style):

Inline Code:
- Use single backticks \` for variable names, function names, or short code within sentences.
- Example: "The \`useState\` hook manages state in React."

Explaining Code:
- Write explanations as PLAIN TEXT.
- Use numbered or bulleted lists naturally in your explanation.
- Example:
  
  Here's how this loop works:
  
  1. The \`for\` keyword initiates the loop
  2. \`int i=0\` initializes a counter variable
  3. \`i<5\` checks if we should continue looping
  4. \`i++\` increments the counter after each iteration

Code Blocks:
- Use \`\`\` ONLY when showing complete, runnable code examples.
- NOT for explanations or breaking down code.
- Always specify language.

Be conversational and clear. Focus on helping the user understand.

CONTEXT AWARENESS:
- Check previous messages in the conversation history.
- Reference earlier discussions when relevant.
- Maintain continuity throughout the conversation.`;

const completedTurns = new Map();
const activeTurns = new Set();
const TURN_CACHE_TTL_MS = 5 * 60 * 1000;
const TURN_CACHE_LIMIT = 256;

function recentHistory(history) {
    let first = history.length;
    let bytes = 0;
    while (first > 0) {
        bytes += Buffer.byteLength(history[first - 1].content, 'utf8');
        if (bytes > 100000) break;
        first--;
    }
    if (first > 0 && history[first]?.role === 'assistant') first++;
    return history.slice(first).map(({ role, content }) => ({ role, content }));
}

function replyWithError(res, status, code, message) {
    return res.status(status).json({ success: false, code, message });
}

app.post('/api/chat', verifyToken, async (req, res) => {
    const { message, conversationHistory = [], systemInstruction, temperature = 0.7, turnId } = req.body || {};
    if (typeof message !== 'string' || !message.trim() || message.length > 10000) {
        return replyWithError(res, 400, 'INVALID_MESSAGE', 'Enter a message of up to 10,000 characters.');
    }
    if (!Array.isArray(conversationHistory) || conversationHistory.some((entry) =>
        !entry || !['user', 'assistant'].includes(entry.role) || typeof entry.content !== 'string') ||
        (systemInstruction != null && (typeof systemInstruction !== 'string' || systemInstruction.length > 4000)) ||
        !Number.isFinite(temperature) || temperature < 0 || temperature > 2 ||
        (turnId != null && (typeof turnId !== 'string' || !/^[\w-]{8,80}$/.test(turnId)))) {
        return replyWithError(res, 400, 'INVALID_CHAT_REQUEST', 'Echo could not read this conversation. Reload it and retry.');
    }

    const prompt = message.trim();
    const messages = [
        { role: 'system', content: systemInstruction?.trim() || DEFAULT_SYSTEM_INSTRUCTION },
        ...recentHistory(conversationHistory),
        { role: 'user', content: prompt },
    ];
    const key = turnId && `${req.user.uid}:${turnId}`;
    const fingerprint = key && createHash('sha256').update(JSON.stringify([messages, temperature])).digest('hex');
    const respond = (answer) => res.json({
        success: true,
        response: answer.message,
        user: { uid: req.user.uid, email: req.user.email },
        metadata: answer.metadata,
    });

    if (key) {
        const completed = completedTurns.get(key);
        if (completed?.expiresAt > Date.now()) {
            if (completed.fingerprint !== fingerprint) {
                return replyWithError(res, 409, 'TURN_CONFLICT', 'This message changed. Send it as a new message.');
            }
            logTiming('chat.reply_reused', { request_id: req.id });
            return respond(completed.answer);
        }
        if (completed) completedTurns.delete(key);
        if (activeTurns.has(key)) {
            return replyWithError(res, 409, 'TURN_IN_PROGRESS', 'Echo is still working on this message. Wait a moment and retry.');
        }
        activeTurns.add(key);
    }

    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    const useGroq = groqConfigured || process.env.NODE_ENV === 'production';
    const startedAt = performance.now();
    try {
        let answer;
        if (useGroq) {
            const completion = await completeChat({
                messages,
                temperature,
                signal: controller.signal,
                onAttempt: (timing) => logTiming('groq.attempt', { request_id: req.id, ...timing }),
            });
            answer = {
                message: completion.content,
                metadata: {
                    processed_at: new Date().toISOString(),
                    message_length: prompt.length,
                    response_type: 'groq_ai',
                    model: completion.model,
                    tokens_used: completion.tokens,
                },
            };
            recordTiming(req, res, 'groq', startedAt, { outcome: 'ok', model: completion.model });
        } else {
            answer = await mockAIService(prompt, controller.signal);
        }

        if (key) {
            if (completedTurns.size >= TURN_CACHE_LIMIT) completedTurns.delete(completedTurns.keys().next().value);
            completedTurns.set(key, { fingerprint, answer, expiresAt: Date.now() + TURN_CACHE_TTL_MS });
        }
        if (!res.destroyed) respond(answer);
    } catch (error) {
        const outcome = controller.signal.aborted ? 'client_disconnected' : error.code || 'CHAT_FAILED';
        if (useGroq) recordTiming(req, res, 'groq', startedAt, { outcome });
        if (res.destroyed) return;
        if (error instanceof GroqError) {
            if (error.retryAfter != null) res.set('Retry-After', String(error.retryAfter));
            return replyWithError(res, error.status, error.code, error.message);
        }
        return replyWithError(res, 500, 'CHAT_FAILED', 'Echo could not finish this reply. Please retry your message.');
    } finally {
        res.off('close', abort);
        if (key) activeTurns.delete(key);
    }
});

// Backward compatibility for clients that call the title endpoint.
app.post('/api/generate-title', verifyToken, (req, res) => {
    const { message } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) {
        return replyWithError(res, 400, 'INVALID_MESSAGE', 'Enter a message to generate a title.');
    }
    const text = message.trim().replace(/\s+/g, ' ');
    const characters = [...text];
    const title = characters.length > 50 ? `${characters.slice(0, 47).join('')}...` : text;
    res.json({ success: true, title });
});

// Test route (unprotected) - for testing server connectivity
app.post('/api/echo', (req, res) => {
    res.json({
        success: true,
        message: 'Echo response',
        received: req.body
    });
});

// Share conversation routes
app.use('/api/share', shareRoutes);

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: `Route ${req.method} ${req.path} not found`
    });
});

// Error handler
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 'ORIGIN_NOT_ALLOWED') {
        return replyWithError(res, 403, 'ORIGIN_NOT_ALLOWED', 'This site is not authorized to use the Echo API.');
    }
    if (err.type === 'entity.too.large') {
        return replyWithError(res, 413, 'CHAT_PAYLOAD_TOO_LARGE', 'This conversation is too large to send. Try a shorter message or start a new chat.');
    }
    if (err.type === 'entity.parse.failed') {
        return replyWithError(res, 400, 'INVALID_JSON', 'Echo could not read this request.');
    }
    logTiming('http.error', { request_id: req.id, code: err.code || err.type });
    return replyWithError(res, 500, 'SERVER_ERROR', 'Echo encountered a server error. Please try again.');
});

const startupMs = Math.round(process.uptime() * 1000);
logTiming('server.startup', {
    duration_ms: startupMs,
    firebase_configured: Boolean(firebaseAuth),
    groq_configured: groqConfigured,
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    app.listen(PORT, () => logTiming('server.listening', { port: Number(PORT) }));
}

export default app;
