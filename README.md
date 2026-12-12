# TaskFlow

A Trello/Jira-style task and project management application.

## Stack

- React + Vite
- FastAPI
- MongoDB
- JWT authentication

## Run locally

1. Start MongoDB:

   ```powershell
   docker compose up -d mongodb
   ```

2. Install and start the API:

   ```powershell
   cd server
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   copy .env.example .env
   uvicorn app.main:app --reload --port 8000
   ```

   To use MongoDB Atlas, set `MONGODB_URI` in `server/.env`.
   Atlas also requires the current network/IP address to be allowed in
   Network Access and a database user with the required permissions.

3. Install and start the React application:

   ```powershell
   cd client
   npm install
   npm run dev
   ```

Open `http://localhost:5173`.

The login screen includes an **Explore with demo workspace** option. If MongoDB is not running, the API explicitly falls back to an in-memory store for local development.

## Deployed application

- Frontend: https://tpms-eight.vercel.app/
- Backend API: https://tpms-pm9m.vercel.app/

The production frontend sends API requests to the deployed backend. Set
`VITE_API_URL` at build time to override the default API base URL.
