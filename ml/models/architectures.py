"""
models/architectures.py
────────────────────────
PyTorch model architectures for each analysis type.
Uses TorchVision pre-trained backbones with custom classifier heads.
"""

import logging
import torch.nn as nn

logger = logging.getLogger(__name__)


def build_efficientnet(num_classes: int = 2) -> nn.Module:
    """
    EfficientNet-B0 with a custom classification head.
    Used for X-ray disease detection.

    Architecture:
        EfficientNet-B0 backbone (ImageNet pre-trained)
        → Dropout(0.3)
        → Linear(1280 → num_classes)
    """
    try:
        from torchvision.models import efficientnet_b0, EfficientNet_B0_Weights
        model = efficientnet_b0(weights=EfficientNet_B0_Weights.DEFAULT)
        in_features = model.classifier[1].in_features
        model.classifier = nn.Sequential(
            nn.Dropout(p=0.3, inplace=True),
            nn.Linear(in_features, num_classes),
        )
        logger.info("Built EfficientNet-B0 with %d output classes", num_classes)
        return model
    except ImportError:
        logger.error("torchvision not installed")
        raise


def build_resnet(num_classes: int = 7, *, pretrained: bool = True) -> nn.Module:
    """
    ResNet-50 with a custom classification head.
    Used for dermatology skin condition classification.

    Architecture:
        ResNet-50 backbone (ImageNet pre-trained)
        → Dropout(0.4)
        → Linear(2048 → num_classes)
    """
    try:
        from torchvision.models import resnet50, ResNet50_Weights
        # A full application checkpoint already supplies the backbone.
        model = resnet50(weights=ResNet50_Weights.DEFAULT if pretrained else None)
        in_features = model.fc.in_features
        model.fc = nn.Sequential(
            nn.Dropout(p=0.4),
            nn.Linear(in_features, num_classes),
        )
        logger.info("Built ResNet-50 with %d output classes", num_classes)
        return model
    except ImportError:
        logger.error("torchvision not installed")
        raise
