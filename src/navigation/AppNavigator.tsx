import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  createNavigationContainerRef,
  DarkTheme,
  DefaultTheme,
  LinkingOptions,
  NavigationContainer,
  useNavigation,
} from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Calendar as CalendarIcon,
  CheckSquare,
  Feather,
  FileText,
  Home,
  KeyRound,
  Plus,
  Settings,
  StickyNote,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { triggerHapticLight, triggerHapticSelection } from '../utils/haptics';
import { PrimaryTabId } from '../types/models';
import { MainTabParamList, RootStackParamList } from '../types/navigation';
import { toDateISO } from '../utils/date';
import { MorphSurface } from '../components/common/MorphSurface';
import { QuickCreateActionId, QuickCreateSheet } from '../components/common/QuickCreateSheet';

import { HomeScreen } from '../screens/HomeScreen';
import { NotesScreen } from '../screens/NotesScreen';
import { CalendarScreen } from '../screens/CalendarScreen';
import { VaultScreen } from '../screens/VaultScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { NoteEditorScreen } from '../screens/NoteEditorScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { ChecklistsScreen } from '../screens/ChecklistsScreen';
import { StickyNotesScreen } from '../screens/StickyNotesScreen';
import { JournalMemoriesScreen } from '../screens/JournalMemoriesScreen';
import { GratitudeScreen } from '../screens/GratitudeScreen';
import { WidgetStudioScreen } from '../screens/WidgetStudioScreen';
import { BirthdaysScreen } from '../screens/BirthdaysScreen';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

const TAB_META: Record<
  PrimaryTabId,
  {
    label: string;
    Icon: React.ComponentType<{ size?: number; color?: string }>;
  }
> = {
  Home: { label: 'Home', Icon: Home },
  Notes: { label: 'Notes', Icon: FileText },
  Calendar: { label: 'Calendar', Icon: CalendarIcon },
  Vault: { label: 'Vault', Icon: KeyRound },
  Settings: { label: 'Settings', Icon: Settings },
  Journal: { label: 'Journal', Icon: Feather },
  Checklists: { label: 'Lists', Icon: CheckSquare },
  Stickies: { label: 'Stickies', Icon: StickyNote },
};

function NotesFilterScreenWrapper() {
  return <NotesScreen isFilterScreen />;
}

function CustomBottomTabBar({
  state,
  navigation,
  onOpenQuickCreate,
}: BottomTabBarProps & { onOpenQuickCreate: () => void }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.tabBarOuter,
        { paddingBottom: Math.max(insets.bottom, 10) },
      ]}
      pointerEvents="box-none"
    >
      <MorphSurface variant="nav" noPadding style={styles.tabBar}>
        {state.routes.map((route, idx) => {
          const tabId = route.name as PrimaryTabId;
          const meta = TAB_META[tabId] ?? TAB_META.Home;
          const focused = state.index === idx;
          const Icon = meta.Icon;

          return (
            <Pressable
              key={route.key}
              onPress={() => {
                triggerHapticSelection();
                navigation.navigate(route.name);
              }}
              style={[
                styles.tabItem,
                focused ? { backgroundColor: tokens.accentSoft } : null,
              ]}
            >
              <Icon
                size={19}
                color={focused ? tokens.accent : tokens.textMuted}
              />
              <Text
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? tokens.accent : tokens.textMuted,
                    fontWeight: focused ? '700' : '500',
                  },
                ]}
                numberOfLines={1}
              >
                {meta.label}
              </Text>
            </Pressable>
          );
        })}

        <Pressable
          onPress={() => {
            triggerHapticLight();
            onOpenQuickCreate();
          }}
          style={[styles.fabBtn, { backgroundColor: tokens.accent }]}
        >
          <Plus size={20} color={tokens.accentOnAccent} />
        </Pressable>
      </MorphSurface>
    </View>
  );
}

function MainTabs() {
  const { settings } = useTheme();
  const stackNav = useNavigation<any>();
  const [quickOpen, setQuickOpen] = useState(false);

  const visibleTabs =
    settings.primaryTabs.length > 0
      ? settings.primaryTabs
      : (['Home', 'Notes', 'Calendar', 'Vault', 'Settings'] as PrimaryTabId[]);

  const handleQuickAction = (action: QuickCreateActionId) => {
    switch (action) {
      case 'text_note':
        stackNav.navigate('NoteEditor', { initialKind: 'note' });
        break;
      case 'journal':
        stackNav.navigate('NoteEditor', {
          initialKind: 'journal',
          initialDateISO: toDateISO(),
        });
        break;
      case 'memory':
        stackNav.navigate('NoteEditor', {
          initialKind: 'memory',
          initialDateISO: toDateISO(),
        });
        break;
      case 'story':
        stackNav.navigate('NoteEditor', { initialKind: 'story' });
        break;
      case 'audio':
        stackNav.navigate('NoteEditor', {
          initialKind: 'audio',
          openAudioRecorder: true,
        });
        break;
      case 'document':
        stackNav.navigate('NoteEditor', {
          initialKind: 'document',
          openAttachmentPicker: true,
        });
        break;
      case 'checklist':
        stackNav.navigate('Checklists', {});
        break;
      case 'sticky':
        stackNav.navigate('StickyNotes');
        break;
      case 'credential':
        stackNav.navigate('MainTabs', { screen: 'Vault' });
        break;
    }
  };

  return (
    <>
      <Tab.Navigator
        screenOptions={{ headerShown: false, lazy: true }}
        tabBar={(props) => (
          <CustomBottomTabBar
            {...props}
            onOpenQuickCreate={() => setQuickOpen(true)}
          />
        )}
      >
        {visibleTabs.map((tabId) => {
          if (tabId === 'Home') {
            return (
              <Tab.Screen key={tabId} name="Home">
                {() => <HomeScreen onOpenQuickCreate={() => setQuickOpen(true)} />}
              </Tab.Screen>
            );
          }
          if (tabId === 'Notes') {
            return (
              <Tab.Screen key={tabId} name="Notes">
                {() => <NotesScreen />}
              </Tab.Screen>
            );
          }
          if (tabId === 'Calendar') {
            return <Tab.Screen key={tabId} name="Calendar" component={CalendarScreen} />;
          }
          if (tabId === 'Vault') {
            return <Tab.Screen key={tabId} name="Vault" component={VaultScreen} />;
          }
          if (tabId === 'Settings') {
            return <Tab.Screen key={tabId} name="Settings" component={SettingsScreen} />;
          }
          if (tabId === 'Journal') {
            return (
              <Tab.Screen
                key={tabId}
                name="Journal"
                component={JournalMemoriesScreen}
              />
            );
          }
          if (tabId === 'Checklists') {
            return <Tab.Screen key={tabId} name="Checklists" component={ChecklistsScreen} />;
          }
          return <Tab.Screen key={tabId} name="Stickies" component={StickyNotesScreen} />;
        })}
      </Tab.Navigator>

      <QuickCreateSheet
        visible={quickOpen}
        onClose={() => setQuickOpen(false)}
        onSelect={handleQuickAction}
      />
    </>
  );
}

const LINKING: LinkingOptions<RootStackParamList> = {
  prefixes: ['myspace://', 'vellum://'],
  config: {
    screens: {
      MainTabs: {
        screens: {
          Home: 'home',
          Notes: 'notes',
          Calendar: 'calendar',
          Vault: 'vault',
          Settings: 'settings',
        },
      } as any,
      NoteEditor: 'note',
      Search: 'search',
      Checklists: 'checklists',
      StickyNotes: 'stickies',
      JournalMemories: 'journal',
      Gratitude: 'gratitude',
      WidgetStudio: 'widgets',
      Birthdays: 'birthdays',
      NotesFilterView: 'notes-filter',
    },
  },
};

function handleNotificationDataNavigation(data: Record<string, unknown> | undefined) {
  if (!data || !navigationRef.isReady()) return;
  const route = String(data.route || data.kind || '');
  if (route === 'Calendar' || route === 'calendar') {
    navigationRef.navigate('MainTabs', {
      screen: 'Calendar',
      params: {
        dateISO: typeof data.dateISO === 'string' ? data.dateISO : undefined,
        eventId: typeof data.eventId === 'string' ? data.eventId : undefined,
      },
    } as any);
    return;
  }
  if (route === 'NoteEditor' || route === 'note') {
    if (typeof data.noteId === 'string') {
      navigationRef.navigate('NoteEditor', { noteId: data.noteId });
    }
    return;
  }
  if (route === 'Checklists' || route === 'checklist') {
    navigationRef.navigate('Checklists', {
      listId: typeof data.listId === 'string' ? data.listId : undefined,
    });
    return;
  }
  if (route === 'JournalMemories' || route === 'journal_daily') {
    navigationRef.navigate('JournalMemories', { initialTab: 'journal' });
    return;
  }
  if (route === 'Gratitude') {
    navigationRef.navigate('Gratitude', {});
    return;
  }
  if (route === 'Birthdays' || route === 'birthday') {
    navigationRef.navigate('Birthdays', {
      birthdayId: typeof data.birthdayId === 'string' ? data.birthdayId : undefined,
    });
  }
}

export function AppNavigator() {
  const { tokens } = useTheme();
  const lastNotificationResponse = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (lastNotificationResponse?.notification?.request?.content?.data) {
      handleNotificationDataNavigation(
        lastNotificationResponse.notification.request.content.data as Record<string, unknown>,
      );
    }
  }, [lastNotificationResponse]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      handleNotificationDataNavigation(
        response.notification.request.content.data as Record<string, unknown>,
      );
    });
    return () => sub.remove();
  }, []);

  const navTheme = tokens.isDark
    ? {
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          background: tokens.background,
          card: tokens.surface,
          text: tokens.text,
          border: tokens.border,
          primary: tokens.accent,
        },
      }
    : {
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: tokens.background,
          card: tokens.surface,
          text: tokens.text,
          border: tokens.border,
          primary: tokens.accent,
        },
      };

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme} linking={LINKING}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: Platform.OS === 'ios' ? 'default' : 'fade_from_bottom',
        }}
      >
        <Stack.Screen name="MainTabs" component={MainTabs} />
        <Stack.Screen name="NoteEditor" component={NoteEditorScreen} />
        <Stack.Screen name="Search" component={SearchScreen} />
        <Stack.Screen name="Checklists" component={ChecklistsScreen} />
        <Stack.Screen name="StickyNotes" component={StickyNotesScreen} />
        <Stack.Screen name="JournalMemories" component={JournalMemoriesScreen} />
        <Stack.Screen name="Gratitude" component={GratitudeScreen} />
        <Stack.Screen name="WidgetStudio" component={WidgetStudioScreen} />
        <Stack.Screen name="Birthdays" component={BirthdaysScreen} />
        <Stack.Screen name="NotesFilterView" component={NotesFilterScreenWrapper} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  tabBarOuter: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 0,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 16,
    gap: 2,
  },
  tabLabel: {
    fontSize: 10.5,
  },
  fabBtn: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
});
