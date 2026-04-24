import { AtSign, Globe, Briefcase, Hash, Camera, Share2 } from "lucide-react";

type Platform = "bluesky" | "x" | "twitter" | "linkedin" | "threads" | "instagram" | "facebook";

const icons: Record<Platform, React.ElementType> = {
  bluesky: AtSign,
  x: Globe,
  twitter: Globe,
  linkedin: Briefcase,
  threads: Hash,
  instagram: Camera,
  facebook: Share2,
};

const labels: Record<Platform, string> = {
  bluesky: "Bluesky",
  x: "X / Twitter",
  twitter: "X / Twitter",
  linkedin: "LinkedIn",
  threads: "Threads",
  instagram: "Instagram",
  facebook: "Facebook",
};

interface PlatformIconProps {
  platform: Platform;
  size?: number;
  className?: string;
  showLabel?: boolean;
}

export default function PlatformIcon({
  platform,
  size = 18,
  className = "",
  showLabel = false,
}: PlatformIconProps) {
  const Icon = icons[platform] ?? Globe;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <Icon size={size} />
      {showLabel && <span>{labels[platform] ?? platform}</span>}
    </span>
  );
}

export { icons, labels };
export type { Platform };
