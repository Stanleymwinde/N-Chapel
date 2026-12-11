"use client";

import { useEffect, useId, useState } from "react";
import { Box, Button } from "@chakra-ui/react";
import { Play } from "lucide-react";

/**
 * A podcast episode player. Nothing loads until "Play" is pressed (so a page
 * of episodes stays light); then the browser's own audio controls take its
 * place, which are keyboard and screen-reader accessible. Opening one
 * episode closes any other open player (back to its Play button). The button
 * follows the Figma "Button / Play" (purple, 14.5px) and "Play latest" (gold, 15px) pills.
 */
const OPEN_EVENT = "nc:episode-open";

export function EpisodePlayer({
  src,
  title,
  duration,
  tone = "light",
  size = "md",
  fullWidth = false,
}: {
  src: string;
  title: string;
  duration?: string;
  tone?: "light" | "dark";
  size?: "md" | "lg";
  /** Fill the container instead of a fixed 20rem on tablet/desktop */
  fullWidth?: boolean;
}) {
  const [on, setOn] = useState(false);
  const id = useId();

  // Only one player open at a time: when another episode opens or starts playing, close this one
  useEffect(() => {
    if (!on) return;
    const close = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) setOn(false);
    };
    window.addEventListener(OPEN_EVENT, close);
    return () => window.removeEventListener(OPEN_EVENT, close);
  }, [on, id]);
  const announce = () => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));

  if (on) {
    return (
      // A definite width: the audio's `width: 100%` counts as zero when its parent sizes
      // to content (e.g. an `auto` grid column), which made the controls vanish.
      <Box w={fullWidth ? "full" : { base: "full", md: "20rem" }} maxW={fullWidth ? "34rem" : "full"}>
        <audio
          controls
          autoPlay
          preload="metadata"
          src={src}
          aria-label={`Play ${title}`}
          style={{ width: "100%", colorScheme: tone === "dark" ? "dark" : "light" }}
          onPlay={announce}
        >
          <a href={src}>Download the episode</a>
        </audio>
      </Box>
    );
  }

  return (
    <Button
      type="button"
      onClick={() => {
        announce();
        setOn(true);
      }}
      variant={tone === "dark" ? "accent" : "primary"}
      size={size}
      h="auto"
      minH="0"
      gap="2"
      pl={size === "lg" ? "20px" : "18px"}
      pr={size === "lg" ? "22px" : "20px"}
      py={size === "lg" ? "12px" : "11px"}
      fontSize={size === "lg" ? "15px" : "14.5px"}
      fontWeight="600"
      aria-label={`Play ${title}${duration ? ` (${duration})` : ""}`}
    >
      <Play size={size === "lg" ? 16 : 14} fill="currentColor" aria-hidden="true" />
      Play{duration ? ` · ${duration}` : ""}
    </Button>
  );
}
