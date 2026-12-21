# Deploying the public demo

The public demo is LearnAssist in **read-only demo mode** (`DEMO_MODE=1`). Visitors can ask about the two sample courses, open cited passages, browse readings and see the evaluation dashboard. On the server, uploads, deletes, course creation and every language-model feature are switched off, questions are limited to 20 a minute per visitor, and only requests addressed to the host's own domain are accepted. No API key is used, so nobody can spend your credits.

## Recommended: Render (free)

Render's free web service gives 512 MB of RAM and a 0.1 CPU share, sleeps after 15 minutes without visitors, and wakes in about a minute. LearnAssist was tested locally under exactly those limits (`docker run --cpus=0.1 --memory=512m`):

| | Result |
|---|---|
| Memory | about 250 MB |
| Start-up after waking | about 86 s |
| Answer time | 0.6 to 1.2 s |

The Docker build seeds the sample courses and embeds every quotable sentence ahead of time (`python -m learnassist.warm`), which is what keeps a 0.1 CPU fast enough. The cached vectors are the model's own, so answers are identical to an uncached run; this was checked against the saved evaluation.

### Steps

1. Push the code to your public GitHub repository (`git push origin main`).
2. Sign in at https://dashboard.render.com with your GitHub account.
3. Choose **New → Blueprint**, select the `learnassist-ai` repository, and confirm. Render reads `render.yaml` and creates a free web service called `learnassist-demo` with demo mode switched on.
4. The first build takes about 5 to 10 minutes. Your demo is then live at `https://learnassist-demo.onrender.com` (Render adds a suffix if that name is taken).

Every push to `main` redeploys automatically.

### Things to know

- The site sleeps after 15 minutes without visitors. The first visit after that shows Render's loading page for about two minutes. Open it yourself shortly before an interview.
- Free services have 750 hours a month, which covers one always-available demo, and 5 GB of outbound bandwidth.
- Data lives only inside the running container and resets on restart. That is fine for a read-only demo.
- Render's own docs say free instances are not meant for production. This is a portfolio demo, not a product.

## Alternative: Hugging Face Spaces (needs PRO)

`deploy/huggingface/` holds a Space configuration that clones the GitHub repository and builds it in demo mode. It was built and tested locally, but Hugging Face now requires a paid PRO plan for Docker Spaces, so Render is the free option.
