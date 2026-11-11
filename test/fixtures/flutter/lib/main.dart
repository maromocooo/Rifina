import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'screens/home_screen.dart';
import 'screens/habit_detail_screen.dart';
import 'screens/settings_page.dart';
import 'screens/stats_screen.dart';

void main() => runApp(const HabitApp());

final _router = GoRouter(
  initialLocation: '/',
  routes: [
    GoRoute(path: '/', builder: (context, state) => const HomeScreen()),
    GoRoute(path: '/habit/:id', builder: (context, state) => HabitDetailScreen(id: state.pathParameters['id']!)),
    GoRoute(path: '/stats', builder: (context, state) => const StatsScreen()),
    GoRoute(path: '/settings', pageBuilder: (context, state) => const MaterialPage(child: SettingsPage())),
  ],
);

class HabitApp extends StatelessWidget {
  const HabitApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(title: 'Habit Tracker', routerConfig: _router);
  }
}
