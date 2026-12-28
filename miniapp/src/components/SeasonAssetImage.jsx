import { useState } from "react";
import { Image } from "@tarojs/components";
import { PUBLIC_ASSET_ORIGIN } from "../data/public-asset-urls.js";

const S6_ASSET = /^\/assets\/(?:spirits\/s6-|skills\/skill_preview_s6_)[a-zA-Z0-9_-]+\.(?:png|webp)$/u;

// Until the formal Web build lands, only the same S6 asset may be served under /pre/.
// Primary URLs stay canonical. Other hosts, seasons and local icons never retry.
function WithPreviewFallback({ src, relative, onError, ...props }) {
  const [retry, setRetry] = useState(false);
  return <Image {...props}
    src={retry ? PUBLIC_ASSET_ORIGIN + "/pre" + relative : src}
    onError={retry ? onError : () => setRetry(true)} />;
}

export default function SeasonAssetImage(props) {
  const { src } = props;
  const relative = typeof src === "string" && src.startsWith(PUBLIC_ASSET_ORIGIN)
    ? src.slice(PUBLIC_ASSET_ORIGIN.length) : "";
  return S6_ASSET.test(relative)
    ? <WithPreviewFallback key={src} {...props} relative={relative} />
    : <Image {...props} />;
}
