import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { UndoAction } from '../types/models';
import { cleanupLegacySampleData } from '../db/sampleData';
import { reconcileWidgetChecklistToggles, syncNativeWidgets } from '../services/widgets';
import { reconcileAllNotifications } from '../services/notifications';
import { FriendlyError, logSafeDevError, mapAppError } from '../utils/errors';

interface AppDataContextValue {
  dbReady: boolean;
  notesRev: number;
  checklistsRev: number;
  stickiesRev: number;
  calendarRev: number;
  gratitudeRev: number;
  metaRev: number;
  bumpNotes: () => void;
  bumpChecklists: () => void;
  bumpStickies: () => void;
  bumpCalendar: () => void;
  bumpGratitude: () => void;
  bumpMeta: () => void;
  bumpAll: () => void;
  activeUndo: UndoAction | null;
  pushUndo: (action: UndoAction) => void;
  dismissUndo: () => void;
  executeUndo: () => Promise<void>;
  appError: FriendlyError | null;
  showError: (err: unknown, context?: string, retryAction?: () => Promise<void> | void) => void;
  dismissError: () => void;
  retryLastError: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const [dbReady, setDbReady] = useState(false);
  const [notesRev, setNotesRev] = useState(0);
  const [checklistsRev, setChecklistsRev] = useState(0);
  const [stickiesRev, setStickiesRev] = useState(0);
  const [calendarRev, setCalendarRev] = useState(0);
  const [gratitudeRev, setGratitudeRev] = useState(0);
  const [metaRev, setMetaRev] = useState(0);
  const [activeUndo, setActiveUndo] = useState<UndoAction | null>(null);
  const [appError, setAppError] = useState<FriendlyError | null>(null);

  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const widgetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryActionRef = useRef<(() => Promise<void> | void) | null>(null);

  const scheduleWidgetSync = useCallback(() => {
    if (widgetTimerRef.current) clearTimeout(widgetTimerRef.current);
    widgetTimerRef.current = setTimeout(() => {
      syncNativeWidgets().catch(() => {});
    }, 600);
  }, []);

  const showError = useCallback(
    (err: unknown, context?: string, retryAction?: () => Promise<void> | void) => {
      logSafeDevError(context ?? 'App', err);
      const mapped = mapAppError(err, context);
      if (mapped.cancelled) return;
      retryActionRef.current = retryAction ?? null;
      setAppError({
        ...mapped,
        retryable: Boolean(retryAction) && mapped.retryable,
      });
    },
    [],
  );

  const dismissError = useCallback(() => {
    retryActionRef.current = null;
    setAppError(null);
  }, []);

  const retryLastError = useCallback(async () => {
    const fn = retryActionRef.current;
    retryActionRef.current = null;
    setAppError(null);
    if (!fn) return;
    try {
      await fn();
    } catch (e) {
      showError(e, 'retry');
    }
  }, [showError]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await cleanupLegacySampleData();
      } catch (err) {
        logSafeDevError('startupCleanup', err);
      }
      if (mounted) {
        await reconcileWidgetChecklistToggles().catch(() => 0);
        setDbReady(true);
        scheduleWidgetSync();
        reconcileAllNotifications().catch((err) => logSafeDevError('reconcileNotifications', err));
      }
    })();
    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        reconcileWidgetChecklistToggles()
          .then((changed) => {
            if (changed > 0) setChecklistsRev((c) => c + 1);
          })
          .catch(() => {});
      }
    });
    return () => {
      mounted = false;
      appSub.remove();
    };
  }, [scheduleWidgetSync]);

  const bumpNotes = useCallback(() => {
    setNotesRev((n) => n + 1);
    scheduleWidgetSync();
  }, [scheduleWidgetSync]);

  const bumpChecklists = useCallback(() => {
    setChecklistsRev((n) => n + 1);
    scheduleWidgetSync();
  }, [scheduleWidgetSync]);

  const bumpStickies = useCallback(() => {
    setStickiesRev((n) => n + 1);
    scheduleWidgetSync();
  }, [scheduleWidgetSync]);

  const bumpCalendar = useCallback(() => {
    setCalendarRev((n) => n + 1);
    scheduleWidgetSync();
  }, [scheduleWidgetSync]);

  const bumpGratitude = useCallback(() => {
    setGratitudeRev((n) => n + 1);
    scheduleWidgetSync();
  }, [scheduleWidgetSync]);

  const bumpMeta = useCallback(() => {
    setMetaRev((n) => n + 1);
  }, []);

  const bumpAll = useCallback(() => {
    setNotesRev((n) => n + 1);
    setChecklistsRev((n) => n + 1);
    setStickiesRev((n) => n + 1);
    setCalendarRev((n) => n + 1);
    setGratitudeRev((n) => n + 1);
    setMetaRev((n) => n + 1);
    scheduleWidgetSync();
  }, [scheduleWidgetSync]);

  const dismissUndo = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setActiveUndo(null);
  }, []);

  const pushUndo = useCallback((action: UndoAction) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setActiveUndo(action);
    undoTimerRef.current = setTimeout(() => {
      setActiveUndo(null);
      undoTimerRef.current = null;
    }, 5500);
  }, []);

  const executeUndo = useCallback(async () => {
    const current = activeUndo;
    dismissUndo();
    if (current) {
      try {
        await current.undo();
        bumpAll();
      } catch (err) {
        showError(err, 'undo');
      }
    }
  }, [activeUndo, dismissUndo, bumpAll, showError]);

  const value = useMemo(
    () => ({
      dbReady,
      notesRev,
      checklistsRev,
      stickiesRev,
      calendarRev,
      gratitudeRev,
      metaRev,
      bumpNotes,
      bumpChecklists,
      bumpStickies,
      bumpCalendar,
      bumpGratitude,
      bumpMeta,
      bumpAll,
      activeUndo,
      pushUndo,
      dismissUndo,
      executeUndo,
      appError,
      showError,
      dismissError,
      retryLastError,
    }),
    [
      dbReady,
      notesRev,
      checklistsRev,
      stickiesRev,
      calendarRev,
      gratitudeRev,
      metaRev,
      bumpNotes,
      bumpChecklists,
      bumpStickies,
      bumpCalendar,
      bumpGratitude,
      bumpMeta,
      bumpAll,
      activeUndo,
      pushUndo,
      dismissUndo,
      executeUndo,
      appError,
      showError,
      dismissError,
      retryLastError,
    ],
  );

  return (
    <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
  );
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used within AppDataProvider');
  return ctx;
}
