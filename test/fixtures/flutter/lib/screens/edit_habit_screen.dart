import 'package:flutter/material.dart';

class EditHabitScreen extends StatelessWidget {
  final String id;
  const EditHabitScreen({super.key, required this.id});

  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('Edit habit')), body: const TextField());
}
