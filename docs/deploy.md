# Deploying the public demo to Hugging Face Spaces

The public demo is LearnAssist in **read-only demo mode** (`DEMO_MODE=1`): visitors can ask about the two sample courses, open cited passages, browse readings and see the evaluation dashboard. Uploads, deletes, course creation and every language-model feature are switched off on the server, questions are rate-limited to 20 a minute per visitor, and the app only accepts requests addressed to `*.hf.space`. No API key is used, so nobody can spend your credits.

The Space holds just two files from `deploy/huggingface/`. Its Dockerfile downloads the code from your public GitHub repository and builds it, so your GitHub README stays clean.

## 1. Push the code to GitHub

Create an empty public repository on GitHub (no README or license, so it doesn't conflict), then from the project folder:

```bash
git remote add origin https://github.com/arai37ASU/learnassist-ai.git
git push -u origin main
```

## 2. Point the Space at your repository

In `deploy/huggingface/Dockerfile`, change the line

```dockerfile
ARG GITHUB_REPO=YOUR_GITHUB_USERNAME/learnassist-ai
```

to your GitHub username and repository name (already set to `arai37ASU/learnassist-ai`).

## 3. Create the Space

1. Go to https://huggingface.co/new-space.
2. Name it `learnassist`, choose **Docker** as the SDK and the **Blank** template, keep the free **CPU basic** hardware, and make it **Public**.
3. In the new Space, open **Files**, choose **Add file → Upload files**, and upload `deploy/huggingface/Dockerfile` and `deploy/huggingface/README.md` (replace the README the Space created).

The build takes about 5 minutes; follow it under **Logs**. The demo is then live at `https://huggingface.co/spaces/YOUR_HF_USERNAME/learnassist`.

## 4. Updating the demo

After you push new commits to GitHub, open the Space's **Settings** and click **Factory rebuild**. The Space does not rebuild by itself, because its own files did not change.

## Things to know

- Free Spaces go to sleep after about 48 hours without visitors. The first visit after that takes a minute or two while it wakes up.
- Data lives only inside the running container and resets on every restart. That's fine for a read-only demo.
- Only the sample courses are shown. To demo your own notes, add them to `data/sample_courses/` and `learnassist/seed.py` before deploying.

## Tested locally

The Space image was built and run with Docker before deployment, using a clean copy of the repository in place of the GitHub download:

```bash
docker build --build-context source=/path/to/clean/copy -t learnassist:hf deploy/huggingface
docker run --rm -p 127.0.0.1:8002:8000 learnassist:hf
```

Checked: pages and cited answers load through an `*.hf.space` host name, deletes return 403, foreign host names return 400, and the container runs as user 1000 as Hugging Face requires.
