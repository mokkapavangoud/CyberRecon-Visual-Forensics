"""Make numeric metadata safe for storage and strict JSON responses."""
from math import isfinite


def safe_numbers(value):
    """Preserve finite numbers, including zero. Represent undefined measurements as null."""
    if isinstance(value, float):
        return value if isfinite(value) else None
    if isinstance(value, dict):
        return {key: safe_numbers(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [safe_numbers(item) for item in value]
    return value
