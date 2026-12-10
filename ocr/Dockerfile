FROM python:3.11-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PADDLE_PDX_MODEL_SOURCE=HUGGINGFACE \
    PADDLE_PDX_CACHE_HOME=/models \
    HOME=/models \
    XDG_CACHE_HOME=/models/.cache \
    HF_HOME=/models/.cache/huggingface \
    HF_HUB_CACHE=/models/.cache/huggingface/hub \
    HF_XET_CACHE=/models/.cache/huggingface/xet \
    MODELSCOPE_CACHE=/models/.cache/modelscope \
    OCR_PORT=8750
WORKDIR /service
COPY deploy/install-image-dependencies.sh /tmp/install-image-dependencies.sh
RUN sed -i 's/\r$//' /tmp/install-image-dependencies.sh \
    && bash /tmp/install-image-dependencies.sh libgomp1 libgl1 libglib2.0-0 \
    && rm -f /tmp/install-image-dependencies.sh
COPY ocr/requirements.txt .
RUN pip install --no-cache-dir --disable-pip-version-check -r requirements.txt
COPY ocr/paddle_service.py .
RUN mkdir -p /models && chown -R 10001:10001 /models /service
USER 10001
EXPOSE 8750
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=5 \
    CMD python -c "from urllib.request import urlopen; urlopen('http://127.0.0.1:8750/health',timeout=3)" || exit 1
CMD ["python","paddle_service.py"]
