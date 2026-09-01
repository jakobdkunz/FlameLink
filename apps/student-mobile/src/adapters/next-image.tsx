import type { ImgHTMLAttributes } from 'react';

type ImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string | { src: string };
  priority?: boolean;
};

export default function Image({ src, priority: _priority, alt, ...props }: ImageProps) {
  return <img {...props} src={typeof src === 'string' ? src : src.src} alt={alt ?? ''} />;
}
