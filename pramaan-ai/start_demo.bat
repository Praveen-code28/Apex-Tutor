@echo off
setlocal
title Apex Tutor - live demo startup order
color 0B

echo ================================================================
echo   APEX TUTOR  -  LIVE DEMO STARTUP CHECKLIST
echo ================================================================
echo.
echo   Run these in THREE separate terminals, in this exact order.
echo   Wait for each step to report ready before starting the next.
echo.
echo   [1/3] OLLAMA  (local LLM + embeddings)
echo   ----------------------------------------------------------------
echo     ollama serve
echo.
echo     If the Ollama tray app is already running, skip the command
echo     and just confirm the models are present:
echo       ollama list
echo       ollama pull qwen3.5:9b
echo       ollama pull nomic-embed-text
echo.
echo   [2/3] SUPABASE  (Postgres 16 + pgvector on port 54322)
echo   ----------------------------------------------------------------
echo     Preferred:   supabase start
echo     This PC:     docker start pramaan-pg
echo.
echo     Use whichever you have installed. Both speak Postgres 16 +
echo     pgvector on 127.0.0.1:54322. pramaan-pg already holds the
echo     full NCERT corpus, so it is the fastest path here.
echo.
echo     First run only (Supabase):   supabase db reset
echo     First run only (bundled db): docker compose --profile local-db up --build
echo.
echo     Supabase Studio: http://127.0.0.1:54323
echo.
echo   [3/3] APEX TUTOR  (API on port 8000, web on port 3000)
echo   ----------------------------------------------------------------
echo     docker compose up --build
echo.
echo     Once the API is healthy, load the demo learners in a fourth
echo     terminal (Rahul, Priya, Meera + mastery history + receipts):
echo       docker compose --profile tools run --rm seed-demo
echo.
echo   Open the demo:
echo     Web    http://localhost:3000
echo     API    http://localhost:8000/docs
echo     Health http://localhost:8000/api/v1/health
echo.
echo ================================================================
echo   NOTES
echo   - Docker Desktop must be running before step 3.
echo   - Containers reach Ollama and Supabase through
echo     host.docker.internal, not 127.0.0.1.
echo   - Do not run Supabase, pramaan-pg and the bundled database at
echo     the same time; all three want port 54322. No Postgres yet?
echo       docker compose --profile local-db up --build
echo ================================================================
echo.
pause
