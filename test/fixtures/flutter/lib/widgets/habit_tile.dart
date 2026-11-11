import 'package:flutter/material.dart';

class HabitTile extends StatelessWidget {
  final String name;
  final VoidCallback onTap;
  const HabitTile({super.key, required this.name, required this.onTap});
  @override
  Widget build(BuildContext context) => ListTile(title: Text(name), onTap: onTap);
}
