import { fireEvent, render } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import SeasonAssetImage from "../src/components/SeasonAssetImage.jsx";

const origin = "https://rococalc.top";
test.each(["/assets/spirits/s6-dragon.png", "/assets/skills/skill_preview_s6_7030660.webp"])(
  "S6 serves %s from the public root first and retries its preview once", (path) => {
    const onError = vi.fn();
    const { container, rerender } = render(<SeasonAssetImage src={origin + path} onError={onError} />);
    const image = () => container.querySelector("img");
    expect(image().src).toBe(origin + path);
    fireEvent.error(image());
    expect(image().src).toBe(origin + "/pre" + path);
    expect(onError).not.toHaveBeenCalled();
    fireEvent.error(image());
    expect(onError).toHaveBeenCalledOnce();
    rerender(<SeasonAssetImage src={origin + "/assets/spirits/s6-5079.webp"} />);
    expect(image().src).toBe(origin + "/assets/spirits/s6-5079.webp");
  },
);
test.each(["https://example.org/assets/spirits/s6-dragon.png", origin + "/assets/spirits/s5-ab.png",
  origin + "/pre/assets/spirits/s6-dragon.png", origin + "/assets/spirits/s6-../other.png"])(
  "never retries unrelated or already retried URLs: %s", (src) => {
    const onError = vi.fn();
    const { container } = render(<SeasonAssetImage src={src} onError={onError} />);
    const image = container.querySelector("img");
    fireEvent.error(image);
    expect(image.src).toBe(src);
    expect(onError).toHaveBeenCalledOnce();
  },
);
