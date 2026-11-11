import 'package:flutter/material.dart';

void main() => runApp(const BudgetApp());

class BudgetApp extends StatelessWidget {
  const BudgetApp({super.key});
  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Pocket Budget',
      initialRoute: '/',
      routes: {
        '/': (context) => const OverviewPage(),
        '/add': (context) => const AddExpensePage(),
        '/history': (_) => const HistoryPage(),
      },
    );
  }
}

class OverviewPage extends StatelessWidget {
  const OverviewPage({super.key});
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Overview')),
      body: Column(children: [
        ElevatedButton(onPressed: () => Navigator.pushNamed(context, '/add'), child: const Text('Add expense')),
        ElevatedButton(onPressed: () => Navigator.of(context).pushNamed('/history'), child: const Text('History')),
      ]),
    );
  }
}

class AddExpensePage extends StatelessWidget {
  const AddExpensePage({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('Add expense')));
}

class HistoryPage extends StatelessWidget {
  const HistoryPage({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('History')));
}
