# Deploy Relief Swarm to Cloud Run (friend-proof)

Takes ~15 minutes. Ends with a public `*.run.app` URL you can submit.

## 0. What you need

- This repo cloned, `main` branch.
- A Google account + a GCP project with **billing enabled** (Cloud Run
  refuses without it; the app itself stays inside the free tier).
- `gcloud` installed and logged in (`gcloud auth login`).

## 1. Project + APIs

```
gcloud config set project YOUR-PROJECT-ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  firestore.googleapis.com
```

## 2. Firestore (free tier, no billing surcharge at demo scale)

```
gcloud firestore databases create --location=asia-south1 \
  --project=YOUR-PROJECT-ID --type=firestore-native
```

## 3. App identity (least privilege, not an owner key)

```
SA=relief-swarm-app@YOUR-PROJECT-ID.iam.gserviceaccount.com
gcloud iam service-accounts create relief-swarm-app \
  --project=YOUR-PROJECT-ID --display-name="Relief Swarm app"
gcloud projects add-iam-policy-binding YOUR-PROJECT-ID \
  --member=serviceAccount:$SA --role=roles/datastore.user --condition=None
gcloud iam service-accounts keys create sa.json --iam-account=$SA \
  --project=YOUR-PROJECT-ID
```

`sa.json` is gitignored. Never commit it, never paste it anywhere.

## 4. Configure

```
cp .env.example .env
```

Fill in: your own `GEMINI_API_KEY` (free from AI Studio — do NOT reuse
 someone else's key, it spends their quota), `GOOGLE_CLOUD_PROJECT`,
 and `GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/sa.json`.

Safer sharing: instead of passing `sa.json` around, add your friend's
Google account to the project with `roles/datastore.user` and let them
mint their own key with step 3.

## 5. Deploy

```
gcloud run deploy relief-swarm --source . --region asia-south1 \
  --allow-unauthenticated --project=YOUR-PROJECT-ID \
  --service-account=$SA \
  --set-env-vars=GOOGLE_CLOUD_PROJECT=YOUR-PROJECT-ID \
  --set-env-vars=GEMINI_API_KEY=your-key-here
```

The deployer needs `iam.serviceAccounts.actAs` on `$SA` (project owners
can grant it to teammates; on your own project you already qualify
after step 3 — if the deploy complains, grant it explicitly).

## 6. Verify (do not skip)

```
URL=$(gcloud run services describe relief-swarm --region asia-south1 \
  --project=YOUR-PROJECT-ID --format='value(status.url)')
curl $URL/health                                   # ai+firestore true
curl -X POST $URL/reset                            # fresh board
# create one order, tick to delivered, confirm 1 order = 1 dispatch
```

Submit the `*.run.app` URL plus the GitHub `.git` link and the LinkedIn
post link. Keep the service live until winners are announced.
