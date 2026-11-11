import 'package:flutter/material.dart';
import 'edit_habit_screen.dart';

class HabitDetailScreen extends StatelessWidget {
  final String id;
  const HabitDetailScreen({super.key, required this.id});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Habit')),
      body: Column(children: [
        TextButton(
          onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => EditHabitScreen(id: id))),
          child: const Text('Edit'),
        ),
        TextButton(
          onPressed: () => showDialog(context: context, builder: (_) => const AlertDialog(title: Text('Delete habit?'))),
          child: const Text('Delete'),
        ),
      ]),
    );
  }
}
