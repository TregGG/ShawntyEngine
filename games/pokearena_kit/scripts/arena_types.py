"""Shared element chart, color helpers, and HUD bar utilities for PokeArena Kit."""
import math

TYPE_CHART = {
    "Fire":     {"Grass": 1.5, "Water": 0.67, "Fire": 0.75},
    "Water":    {"Fire": 1.5, "Grass": 0.67, "Electric": 0.85, "Water": 0.75},
    "Grass":    {"Water": 1.5, "Electric": 1.15, "Fire": 0.67, "Grass": 0.75},
    "Electric": {"Water": 1.5, "Grass": 0.67, "Electric": 0.75},
    "Normal":   {},
}

ELEMENT_COLORS = {
    "Fire":     (1.0, 0.45, 0.22),
    "Water":    (0.32, 0.78, 1.0),
    "Grass":    (0.42, 0.92, 0.48),
    "Electric": (1.0, 0.90, 0.28),
    "Normal":   (0.88, 0.88, 0.94),
}


def get_multiplier(atk_element, def_element):
    return TYPE_CHART.get(atk_element, {}).get(def_element, 1.0)


def effectiveness_label(mult):
    if mult >= 1.35:
        return "SUPER EFFECTIVE!"
    if mult <= 0.75:
        return "Resisted"
    return ""


def hex_to_rgba(hex_str, alpha=1.0):
    s = str(hex_str or "#ffffff").strip().lstrip("#")
    if len(s) != 6:
        return (1.0, 1.0, 1.0, alpha)
    try:
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
        return (r, g, b, alpha)
    except ValueError:
        return (1.0, 1.0, 1.0, alpha)


def hex_to_rgb(hex_str):
    r, g, b, _ = hex_to_rgba(hex_str, 1.0)
    return (r, g, b)


def make_bar(current, maximum, width=10):
    mx = max(1e-4, float(maximum))
    ratio = max(0.0, min(1.0, float(current) / mx))
    filled = int(round(ratio * width))
    return "[" + ("#" * filled) + ("-" * (width - filled)) + "]"


def angle_to_vec(radians_val):
    return (math.cos(radians_val), math.sin(radians_val))


def vec_angle(dx, dy):
    return math.atan2(dy, dx)
