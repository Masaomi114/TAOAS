"""Draw the TAOAS app icon (packaging/taoas.ico) from the same shapes as the favicon.

The icon is already in the repository, so you only need this script if the
design changes. It needs Pillow, which is not an app dependency:

    python -m pip install pillow
    python packaging/make_icon.py

The design copies frontend/public/favicon.svg (a 32 x 32 drawing): a blue
rounded square with a white compass ring and a diamond-shaped needle.
"""

from pathlib import Path

from PIL import Image, ImageDraw

OUTPUT_FILE = Path(__file__).resolve().parent / "taoas.ico"
# Windows picks the best size for each place (taskbar, Explorer, title bar).
ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
# Draw large, then shrink: this gives smooth edges at every size.
CANVAS = 1024
SCALE = CANVAS / 32  # favicon.svg uses a 32 x 32 view box
BLUE = (0, 122, 255, 255)  # #007AFF, the favicon background
WHITE = (255, 255, 255, 255)


def draw_icon() -> Image.Image:
    """Return the icon at CANVAS x CANVAS pixels."""
    image = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    # <rect width="32" height="32" rx="7" fill="#007AFF"/>
    draw.rounded_rectangle((0, 0, CANVAS - 1, CANVAS - 1), radius=round(7 * SCALE), fill=BLUE)

    # <circle cx="16" cy="16" r="9" stroke-width="1.75"/> (a little thicker so 16 px stays visible)
    stroke = round(2.0 * SCALE)
    radius = 9 * SCALE
    centre = 16 * SCALE
    draw.ellipse(
        (centre - radius - stroke / 2, centre - radius - stroke / 2, centre + radius + stroke / 2, centre + radius + stroke / 2),
        outline=WHITE,
        width=stroke,
    )

    # <path d="M19.8 12.2 17.7 17.7 12.2 19.8 14.3 14.3Z"/>: the needle.
    needle = [(19.8, 12.2), (17.7, 17.7), (12.2, 19.8), (14.3, 14.3)]
    points = [(x * SCALE, y * SCALE) for x, y in needle]
    draw.line(points + [points[0], points[1]], fill=WHITE, width=stroke, joint="curve")
    return image


def main() -> None:
    """Save every icon size into one .ico file."""
    icon = draw_icon()
    icon.save(OUTPUT_FILE, format="ICO", sizes=[(size, size) for size in ICON_SIZES])
    print(f"Wrote {OUTPUT_FILE}")


if __name__ == "__main__":
    main()
