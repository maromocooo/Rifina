import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../widgets/habit_tile.dart';
import 'new_habit_sheet.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Today'),
        actions: [
          IconButton(icon: const Icon(Icons.settings), tooltip: 'Settings', onPressed: () => context.push('/settings')),
        ],
      ),
      body: ListView(
        children: [
          HabitTile(name: 'Read 20 pages', onTap: () => context.go('/habit/1')),
        ],
      ),
      floatingActionButton: FloatingActionButton(
        onPressed: () => showModalBottomSheet(context: context, builder: (_) => const NewHabitSheet()),
        child: const Icon(Icons.add),
      ),
      bottomNavigationBar: BottomNavigationBar(
        items: const [
          BottomNavigationBarItem(icon: Icon(Icons.today), label: 'Today'),
          BottomNavigationBarItem(icon: Icon(Icons.bar_chart), label: 'Stats'),
        ],
        onTap: (i) => context.go(i == 0 ? '/' : '/stats'),
      ),
    );
  }
}
