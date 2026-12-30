"""Brain MRI classification for the authenticated, signed brain_mri dispatcher task."""

import base64
import io
import logging

from PIL import Image, ImageOps

from models.registry import get_mri_model
from service_errors import ServiceRequestError
from utils.preprocessing import IMAGENET_MEAN, IMAGENET_STD

logger = logging.getLogger(__name__)


def _unavailable():
    return ServiceRequestError(503, "MRI_UNAVAILABLE", "Brain MRI classification is unavailable.")


def _read_slice(upload):
    # The shared upload validator has already checked size, MIME, pixels and file structure.
    # Force full decoding too, since JPEG verification alone can miss truncated data.
    try:
        content = base64.b64decode(upload["contentBase64"], validate=True)
        with Image.open(io.BytesIO(content), formats=("JPEG", "PNG")) as image:
            if getattr(image, "n_frames", 1) != 1:
                raise ValueError("Expected one slice")
            image.load()
            return ImageOps.exif_transpose(image).convert("L")
    except (OSError, ValueError, SyntaxError) as exc:
        raise ServiceRequestError(400, "UPLOAD_INVALID", "Upload one readable brain MRI slice.") from exc


def image_to_tensor(image, target_size):
    import torch
    from torchvision.transforms.functional import pil_to_tensor

    size = (target_size, target_size)
    resized = ImageOps.contain(image, size, method=Image.Resampling.LANCZOS)
    canvas = Image.new("L", size, 0)
    canvas.paste(resized, ((target_size-resized.width)//2, (target_size-resized.height)//2))
    x = pil_to_tensor(canvas).float().div_(255).repeat(3, 1, 1)
    mean = torch.tensor(IMAGENET_MEAN)[:, None, None]
    std = torch.tensor(IMAGENET_STD)[:, None, None]
    return ((x-mean)/std).unsqueeze(0)


def _classification_response(label):
    return {"type": "mri", "classification": label, "confidence": None, "urgencyLevel": "unknown"}


def run_mri_analysis(data, config):
    # Express must verify the anatomy before signing for this task. A generic
    # mri_scan result cannot establish whether the scan depicts the brain.
    if data.get("modality") != "mri" or data["modalityVerification"].get("anatomy") != "brain":
        raise ServiceRequestError(422, "BRAIN_MRI_UNVERIFIED", "A verified brain MRI is required.")
    image = _read_slice(data["file"])
    if not config.MRI_ENABLED:
        raise _unavailable()
    bundle = get_mri_model(config)
    if bundle is None:
        raise _unavailable()
    model, labels = bundle
    try:
        import torch

        tensor = image_to_tensor(image, target_size=config.MRI_IMAGE_SIZE)
        with torch.inference_mode():
            logits = model(tensor.to(config.DEVICE))
            if logits.shape != (1, len(labels)) or not torch.isfinite(logits).all():
                raise ValueError("Invalid MRI model output")
            index = logits.argmax(dim=1).item()
    except Exception as exc:
        logger.exception("Dedicated brain MRI inference failed")
        raise _unavailable() from exc
    return _classification_response(labels[index])
