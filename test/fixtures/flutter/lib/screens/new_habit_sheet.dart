import 'package:flutter/material.dart';

class NewHabitSheet extends StatelessWidget {
  const NewHabitSheet({super.key});

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      const TextField(decoration: InputDecoration(labelText: 'Habit name')),
      ElevatedButton(onPressed: () => Navigator.pop(context), child: const Text('Add habit')),
    ]);
  }
}
