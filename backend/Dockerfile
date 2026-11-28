# The CareCircle API and background jobs, for a server (see deploy/AZURE.md).
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY alembic.ini .
COPY migrations ./migrations
COPY app ./app

# Photos and documents live on a volume mounted at /data (PHOTO_DIR and STORAGE_DIR).
RUN useradd --create-home carecircle && mkdir -p /data && chown carecircle /data
USER carecircle

EXPOSE 8000
# Caddy in front terminates HTTPS and passes the real address and scheme.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
