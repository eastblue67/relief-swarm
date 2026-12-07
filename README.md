# Relief Swarm — Autonomous Emergency Response & Supply Chain Logistics

AI-coordinated relief distribution: storm monitoring, fleet tracking, depot
inventory, safe-route scoring, and autonomous dispatch by specialised agents.

## Run locally (conda)

```
conda activate promptwars
cd projects/promptwars-relief-swarm
python app.py
```

Open http://127.0.0.1:8080. Health: `/health`.

## Optional Google backends

- Firestore: set `GOOGLE_CLOUD_PROJECT` (falls back to an in-memory store).
  With app credentials (`GOOGLE_APPLICATION_CREDENTIALS` pointing at a
  service-account key with `roles/datastore.user`), all collections persist
  in Firestore. Database: `asia-south1`, Native mode.
- Gemini: set `GEMINI_API_KEY` (falls back to deterministic logic).

## Tests

```
conda activate promptwars
python -m pytest -q
```

## Docker / Cloud Run

```
docker build -t relief-swarm .
docker run -p 8080:8080 relief-swarm
gcloud run deploy relief-swarm --source . --allow-unauthenticated --region asia-south1
```

Keep the Cloud Run URL public and live until winners are announced.
The submitted GitHub link must end in `.git`, repo public, 1 branch, under 10 MB.
