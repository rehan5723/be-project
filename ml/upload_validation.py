"""Validate uploaded file bytes and resource bounds before any analysis runs."""

import base64
import binascii
import io

from service_errors import ServiceRequestError


def _invalid(message="The uploaded file is invalid."):
    return ServiceRequestError(400, "UPLOAD_INVALID", message)


def _unsupported(message="The uploaded file type is not supported or does not match its content."):
    return ServiceRequestError(415, "UPLOAD_UNSUPPORTED_TYPE", message)


def _too_large(message="The uploaded document exceeds a configured processing limit."):
    return ServiceRequestError(413, "UPLOAD_LIMIT_EXCEEDED", message)


def _declared_type_matches(data: bytes, declared: str) -> str:
    if data[:1024].find(b"%PDF-") >= 0:
        actual = "application/pdf"
    elif data.startswith(b"\x89PNG\r\n\x1a\n"):
        actual = "image/png"
    elif data.startswith(b"\xff\xd8\xff"):
        actual = "image/jpeg"
    elif len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        actual = "image/webp"
    else:
        raise _unsupported()
    if declared != actual:
        raise _unsupported()
    return actual


def validate_file_payload(file_payload, config) -> None:
    """Raise a typed 4xx error for malformed, spoofed, or oversized uploads."""
    if file_payload is None:
        return
    if not isinstance(file_payload, dict):
        raise _invalid()
    declared = file_payload.get("mimeType")
    encoded = file_payload.get("contentBase64")
    allowed = {"application/pdf", "image/jpeg", "image/png", "image/webp"}
    if not isinstance(declared, str) or declared not in allowed:
        raise _unsupported()
    if not isinstance(encoded, str) or not encoded:
        raise _invalid()

    max_bytes = int(config.get("MAX_UPLOAD_BYTES", 10 * 1024 * 1024))
    max_encoded = 4 * ((max_bytes + 2) // 3) + 8
    if len(encoded) > max_encoded:
        raise _too_large()
    try:
        content = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise _invalid()
    if not content:
        raise _invalid()
    if len(content) > max_bytes:
        raise _too_large()
    actual = _declared_type_matches(content, declared)

    if actual == "application/pdf":
        try:
            import fitz

            document = fitz.open(stream=content, filetype="pdf")
            try:
                pages = document.page_count
                if pages < 1:
                    raise _invalid("The uploaded PDF contains no readable pages.")
                if pages > int(config.get("MAX_PDF_PAGES", 20)):
                    raise _too_large("The PDF exceeds the configured page limit.")
                max_pixels = int(config.get("MAX_IMAGE_PIXELS", 25_000_000))
                render_scale = 250 / 72  # report OCR's highest configured render resolution
                for page in document:
                    rect = page.rect
                    rendered_width = max(1, int(rect.width * render_scale + 0.999))
                    rendered_height = max(1, int(rect.height * render_scale + 0.999))
                    if rendered_width * rendered_height > max_pixels:
                        raise _too_large("A PDF page exceeds the configured raster pixel limit.")
            finally:
                document.close()
        except Exception as exc:
            if isinstance(exc, ServiceRequestError):
                raise
            raise _invalid("The uploaded PDF is damaged or unreadable.") from exc
        return

    try:
        from PIL import Image

        image = Image.open(io.BytesIO(content))
        image_format = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}.get(image.format)
        width, height = image.size
        if image_format != actual or width < 1 or height < 1:
            raise _invalid("The uploaded image is damaged or unreadable.")
        if width * height > int(config.get("MAX_IMAGE_PIXELS", 25_000_000)):
            raise _too_large("The image exceeds the configured pixel limit.")
        image.verify()
    except ServiceRequestError:
        raise
    except Exception as exc:
        from PIL import Image

        if isinstance(exc, Image.DecompressionBombError):
            raise _too_large("The image exceeds the configured pixel limit.") from exc
        raise _invalid("The uploaded image is damaged or unreadable.") from exc
