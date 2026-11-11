package com.example.notes.ui

import androidx.compose.material3.*
import androidx.compose.runtime.Composable

@Composable
fun NoteEditorScreen(onDone: () -> Unit) {
    TextField(value = "", onValueChange = {}, placeholder = { Text("Write something") })
    Button(onClick = onDone) { Text("Save") }
}

@Composable
fun SearchScreen() {
    SearchBar(query = "", onQueryChange = {}, onSearch = {}, active = false, onActiveChange = {}) {}
}

@Composable
fun SettingsScreen() {
    Switch(checked = true, onCheckedChange = {})
    Text("Daily reminder")
}

@Composable
fun ConfirmDeleteDialog(onConfirm: () -> Unit) {
    AlertDialog(onDismissRequest = {}, confirmButton = { TextButton(onClick = onConfirm) { Text("Delete") } }, title = { Text("Delete this note?") })
}
