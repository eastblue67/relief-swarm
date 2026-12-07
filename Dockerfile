FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8080

# Single worker: the store is in-memory until Firestore is configured,
# and separate workers would each hold a different slice of state.
CMD exec gunicorn --bind :$PORT --workers 1 --threads 4 --timeout 60 app:app
