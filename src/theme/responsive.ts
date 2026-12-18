import { useWindowDimensions } from 'react-native';

export type BreakpointTier = 'phone_sm' | 'phone' | 'tablet' | 'desktop';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isLandscape: boolean;
  bp: BreakpointTier;
  isCompactPhone: boolean;
  isTabletOrLarger: boolean;
  useNavRail: boolean;
  useSplitPane: boolean;
  maxContentWidth: number;
  horizontalPadding: number;
  listColumns: (preferred?: number) => number;
  calendarCellSize: (compact: boolean) => number;
}

export function computeResponsiveMetrics(width: number, height: number): ResponsiveMetrics {
  const isLandscape = width > height;
  const bp: BreakpointTier =
    width >= 1024
      ? 'desktop'
      : width >= 640
      ? 'tablet'
      : width < 370
      ? 'phone_sm'
      : 'phone';

  const isCompactPhone = bp === 'phone_sm';
  const isTabletOrLarger = bp === 'tablet' || bp === 'desktop';
  const useNavRail = width >= 720;
  const useSplitPane = width >= 900;
  const maxContentWidth = bp === 'desktop' ? 1240 : bp === 'tablet' ? 920 : width;
  const horizontalPadding = bp === 'phone_sm' ? 12 : bp === 'phone' ? 16 : 24;

  return {
    width,
    height,
    isLandscape,
    bp,
    isCompactPhone,
    isTabletOrLarger,
    useNavRail,
    useSplitPane,
    maxContentWidth,
    horizontalPadding,
    listColumns: (preferred = 2) => {
      if (bp === 'desktop') return Math.max(preferred, 3);
      if (bp === 'tablet') return Math.max(preferred, 2);
      return preferred;
    },
    calendarCellSize: (compact: boolean) => {
      const usableW = Math.min(width, 640) - horizontalPadding * 2 - 24;
      const colW = Math.floor(usableW / 7);
      const maxCell = compact ? 38 : 50;
      const minCell = isCompactPhone ? 30 : 34;
      return Math.max(minCell, Math.min(maxCell, colW));
    },
  };
}

export function useResponsiveLayout(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  return computeResponsiveMetrics(width, height);
}
