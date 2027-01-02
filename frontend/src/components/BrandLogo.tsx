import type { Language, ThemeMode } from '@/types/transit';
import { SanchariYatraLogo, SanchariYatraMark } from './SanchariYatraLogo';

export { SanchariYatraLogo, SanchariYatraMark };

export function SanchariPinIcon({ size = 40 }: { size?: number }) {
  return <SanchariYatraMark size={size} />;
}

interface BrandLogoProps {
  language: Language;
  theme?: ThemeMode;
  compact?: boolean;
  onDarkHeader?: boolean;
}

/**
 * Backward-compatible wrapper around <SanchariYatraLogo /> (Logo 02).
 */
export function BrandLogo({
  language,
  theme = 'light',
  compact = false,
  onDarkHeader = false,
}: BrandLogoProps) {
  return (
    <SanchariYatraLogo
      language={language}
      theme={theme}
      compact={compact}
      onDarkHeader={onDarkHeader}
      variant={onDarkHeader || theme === 'dark' ? (compact ? 'compact' : 'dark') : compact ? 'compact' : 'full'}
    />
  );
}
