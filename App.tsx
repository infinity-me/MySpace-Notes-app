import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { SecurityProvider } from './src/security/SecurityContext';
import { AppDataProvider, useAppData } from './src/state/AppDataContext';
import { AppNavigator } from './src/navigation/AppNavigator';
import { AuthGateModal } from './src/components/common/AuthGateModal';
import { UndoToast } from './src/components/common/UndoToast';
import { ErrorSnackbar } from './src/components/common/ErrorSnackbar';

function RootAppContent() {
  const { tokens, isReady } = useTheme();
  const { appError, dismissError, retryLastError } = useAppData();
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isReady) {
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }).start();
    }
  }, [isReady, fadeAnim]);

  return (
    <Animated.View style={[styles.root, { opacity: fadeAnim }]}>
      <StatusBar style={tokens.isDark ? 'light' : 'dark'} />
      <AppNavigator />
      <UndoToast />
      <ErrorSnackbar
        error={appError}
        onDismiss={dismissError}
        onRetry={appError?.retryable ? retryLastError : undefined}
      />
      <AuthGateModal />
    </Animated.View>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider>
          <SecurityProvider>
            <AppDataProvider>
              <RootAppContent />
            </AppDataProvider>
          </SecurityProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
