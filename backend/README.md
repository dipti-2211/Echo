# AI Chatbot Backend API

Echo serves its Firebase-authenticated chat and sharing API through `server.js`. The frontend stores chat history in Firestore. The authentication and conversation examples later in this file describe the legacy MongoDB and JWT routers. See the [deployment guide](../VERCEL_DEPLOYMENT.md) for the running service and smoke tests.

## Tech Stack

- **Node.js** - Runtime environment
- **Express.js** - Web framework
- **MongoDB** - Database
- **Mongoose** - ODM for MongoDB
- **JWT** - Authentication
- **Groq** - GPT-OSS 120B through the OpenAI-compatible API
- **CORS** - Cross-origin resource sharing
- **Dotenv** - Environment variables

## Features

- ✅ **Auto-signup**: Automatically creates user accounts on first login
- ✅ **JWT Authentication**: Secure token-based authentication
- ✅ **Conversation Management**: Store and retrieve chat history
- ✅ **Groq Integration**: AI responses using GPT-OSS 120B
- ✅ **Error Handling**: Comprehensive error handling with try/catch
- ✅ **Security**: Protected routes with JWT middleware
- ✅ **MongoDB Integration**: Efficient data storage with Mongoose

## Installation

1. **Install dependencies with Node.js 20 or later.**

```bash
cd backend
npm ci
```

2. **Configure Environment Variables**

Create a `.env` file in the backend directory:

```env
# Server Configuration
NODE_ENV=development
PORT=5001
FRONTEND_URL=http://localhost:5173

# Firebase Admin service account for the same Firebase project as the frontend
FIREBASE_PROJECT_ID=your-firebase-project
FIREBASE_CLIENT_EMAIL=your-service-account-email
FIREBASE_PRIVATE_KEY="your-service-account-private-key"

GROQ_API_KEY=your-server-side-groq-key
GROQ_MODEL=openai/gpt-oss-120b
GROQ_MAX_TOKENS=2000
```

Use `FIREBASE_SERVICE_ACCOUNT_PATH` as an alternative to the three Firebase Admin variables. Keep the key file outside the repository. For compatibility, `OPENAI_API_KEY` can supply an existing Groq key with a `gsk_` prefix. Use `GROQ_MODEL` to set the model.

3. **Run the server.**

Development mode (with auto-restart):

```bash
npm run dev
```

Production mode:

```bash
npm start
```

## API Endpoints

### Authentication

#### POST `/api/auth/login`

Login or register a user (auto-signup if user doesn't exist)

**Request Body:**

```json
{
  "name": "John Doe",
  "email": "john@example.com",
  "googleId": "optional_google_id"
}
```

**Response:**

```json
{
  "success": true,
  "message": "Login successful",
  "token": "jwt_token_here",
  "user": {
    "id": "user_id",
    "name": "John Doe",
    "email": "john@example.com",
    "createdAt": "2025-11-27T00:00:00.000Z"
  }
}
```

#### GET `/api/auth/verify`

Verify JWT token and get user info (Protected)

**Headers:**

```
Authorization: Bearer your_jwt_token
```

### Chat & Conversations

#### GET `/api/history/:userId`

Fetch conversation history for a user (Protected)

**Response:**

```json
{
  "success": true,
  "count": 5,
  "conversations": [
    {
      "id": "conversation_id",
      "title": "Previous Code Help",
      "lastActivity": "2025-11-27T00:00:00.000Z"
    }
  ]
}
```

#### GET `/api/conversation/:conversationId`

Get full conversation with all messages (Protected)

**Response:**

```json
{
  "success": true,
  "conversation": {
    "id": "conversation_id",
    "title": "Marketing Plan",
    "messages": [
      {
        "sender": "user",
        "text": "Help me create a marketing plan",
        "timestamp": "2025-11-27T00:00:00.000Z"
      },
      {
        "sender": "ai",
        "text": "I'd be happy to help...",
        "timestamp": "2025-11-27T00:00:01.000Z"
      }
    ],
    "lastActivity": "2025-11-27T00:00:01.000Z"
  }
}
```

#### POST `/api/chat`

Send a message and get AI response (Protected)

**Request Body:**

```json
{
  "userId": "user_id",
  "message": "What is React?",
  "conversationId": "optional_conversation_id"
}
```

**Response:**

```json
{
  "success": true,
  "message": "Message sent successfully",
  "conversationId": "conversation_id",
  "response": "React is a JavaScript library...",
  "conversation": {
    "id": "conversation_id",
    "title": "What is React?",
    "messageCount": 2
  }
}
```

#### DELETE `/api/conversation/:conversationId`

Delete a conversation (Protected)

**Request Body:**

```json
{
  "userId": "user_id"
}
```

## Database Models

### User Schema

```javascript
{
  name: String (required, 2-50 chars),
  email: String (required, unique, validated),
  googleId: String (unique, optional),
  createdAt: Date (auto-generated),
  timestamps: true
}
```

### Conversation Schema

```javascript
{
  userId: ObjectId (ref: 'User', required),
  title: String (required, default: 'New Conversation'),
  messages: [{
    sender: String (enum: ['user', 'ai']),
    text: String (required),
    timestamp: Date (auto-generated)
  }],
  lastActivity: Date (auto-updated),
  timestamps: true
}
```

## Project Structure

```
backend/
├── config/
│   └── database.js           # MongoDB connection
├── controllers/
│   ├── authController.js     # Authentication logic
│   └── chatController.js     # Chat & conversation logic
├── middleware/
│   ├── authMiddleware.js     # JWT verification
│   └── errorMiddleware.js    # Error handling
├── models/
│   ├── User.js              # User schema
│   └── Conversation.js      # Conversation schema
├── routes/
│   ├── authRoutes.js        # Auth endpoints
│   └── chatRoutes.js        # Chat endpoints
├── .env.example             # Environment variables template
├── .gitignore              # Git ignore rules
├── package.json            # Dependencies
├── server.js               # Main server file
└── README.md               # This file
```

## Security Features

- **JWT Authentication**: All protected routes require valid JWT tokens
- **Password Hashing**: Ready for bcrypt integration if needed
- **Input Validation**: Mongoose schema validation
- **Error Handling**: Comprehensive try/catch blocks
- **CORS Protection**: Configurable origin restrictions
- **Environment Variables**: Sensitive data in .env files

## Error Handling

All endpoints return consistent error responses:

```json
{
  "success": false,
  "message": "Error description",
  "error": "Detailed error (development only)"
}
```

## Testing

Test the API health:

```bash
curl http://localhost:5001/api/health
```

## Production Deployment

1. Set `NODE_ENV=production` in .env
2. Use a secure `JWT_SECRET`
3. Configure MongoDB Atlas or production database
4. Set up proper CORS origins
5. Use process manager (PM2) for production
6. Enable HTTPS
7. Set up monitoring and logging

## Dependencies

```json
{
  "bcryptjs": "^2.4.3",
  "cors": "^2.8.5",
  "dotenv": "^16.4.5",
  "express": "^4.19.2",
  "jsonwebtoken": "^9.0.2",
  "mongoose": "^8.7.1",
  "openai": "^4.67.3"
}
```

## License

MIT
