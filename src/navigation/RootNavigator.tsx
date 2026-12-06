import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomTabBarProps, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../state/AppContext';
import { RootStackParamList, TabParamList } from './types';
import DashboardScreen from '../screens/Dashboard/DashboardScreen';
import StudentsScreen from '../screens/Students/StudentsScreen';
import StudentFormScreen from '../screens/Students/StudentFormScreen';
import StudentDetailsScreen from '../screens/StudentDetails/StudentDetailsScreen';
import FeesScreen from '../screens/Fees/FeesScreen';
import PaymentFormScreen from '../screens/Fees/PaymentFormScreen';
import PaymentDetailsScreen from '../screens/Fees/PaymentDetailsScreen';
import CalendarScreen from '../screens/Calendar/CalendarScreen';
import SettingsScreen from '../screens/Settings/SettingsScreen';
import SecurityScreen from '../screens/Settings/SecurityScreen';
import BackupScreen from '../screens/Settings/BackupScreen';
import AboutScreen from '../screens/Settings/AboutScreen';
import SmsCenterScreen from '../screens/SMS/SmsCenterScreen';
import SmsHistoryScreen from '../screens/SMS/SmsHistoryScreen';
import SmsSettingsScreen from '../screens/SMS/SmsSettingsScreen';
import ReportsScreen from '../screens/Reports/ReportsScreen';
import ReceiptScreen from '../screens/Receipts/ReceiptScreen';

const Tab = createBottomTabNavigator<TabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const TABS: { name: keyof TabParamList; icon: string; label: string }[] = [
  { name: 'Home', icon: '⌂', label: 'Home' },
  { name: 'Students', icon: '👥', label: 'Students' },
  { name: 'Fees', icon: '💰', label: 'Fees' },
  { name: 'Calendar', icon: '📆', label: 'Calendar' },
  { name: 'Settings', icon: '⚙️', label: 'Settings' },
];

function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { backgroundColor: t.navBg, borderTopColor: t.border, paddingBottom: 12 + insets.bottom }]}>
      {state.routes.map((r, i) => {
        const tab = TABS.find(x => x.name === r.name)!;
        const focused = state.index === i;
        const color = focused ? (t.mode === 'dark' ? '#B89EFF' : t.primary) : t.muted;
        return (
          <Pressable
            key={r.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={tab.label}
            onPress={() => {
              const e = navigation.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
              if (!focused && !e.defaultPrevented) navigation.navigate(r.name as never);
            }}
            style={styles.item}>
            <Text style={{ fontSize: 19, color }}>{tab.icon}</Text>
            <Text style={{ fontSize: 9.5, color, marginTop: 4, fontWeight: focused ? '700' : '500' }}>{tab.label}</Text>
            {focused && <View style={[styles.dot, { backgroundColor: color }]} />}
          </Pressable>
        );
      })}
    </View>
  );
}

function Tabs() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={p => <TabBar {...p} />}>
      <Tab.Screen name="Home" component={DashboardScreen} />
      <Tab.Screen name="Students" component={StudentsScreen} />
      <Tab.Screen name="Fees" component={FeesScreen} />
      <Tab.Screen name="Calendar" component={CalendarScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  const t = useTheme();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: t.bg } }}>
      <Stack.Screen name="Tabs" component={Tabs} />
      <Stack.Screen name="StudentDetails" component={StudentDetailsScreen} />
      <Stack.Screen name="StudentForm" component={StudentFormScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="PaymentForm" component={PaymentFormScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="PaymentDetails" component={PaymentDetailsScreen} />
      <Stack.Screen name="Receipt" component={ReceiptScreen} />
      <Stack.Screen name="SmsCenter" component={SmsCenterScreen} />
      <Stack.Screen name="SmsHistory" component={SmsHistoryScreen} />
      <Stack.Screen name="SmsSettings" component={SmsSettingsScreen} />
      <Stack.Screen name="Reports" component={ReportsScreen} />
      <Stack.Screen name="Backup" component={BackupScreen} />
      <Stack.Screen name="Security" component={SecurityScreen} />
      <Stack.Screen name="About" component={AboutScreen} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-around', borderTopWidth: 1, paddingTop: 10, paddingHorizontal: 3 },
  item: { flex: 1, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, marginTop: 3 },
});
