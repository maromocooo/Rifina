package com.example.notes.ui

import androidx.compose.material3.*
import androidx.compose.runtime.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NoteDetailScreen(noteId: String, onEdit: (String) -> Unit, onDelete: () -> Unit) {
    var showShare by remember { mutableStateOf(false) }
    Scaffold(topBar = { TopAppBar(title = { Text("Note") }) }) { padding ->
        Button(onClick = { onEdit(noteId) }) { Text("Edit") }
        TextButton(onClick = onDelete) { Text("Delete") }
        OutlinedButton(onClick = { showShare = true }) { Text("Share") }
    }
    if (showShare) {
        ModalBottomSheet(onDismissRequest = { showShare = false }) {
            ShareSheetContent()
        }
    }
}

@Composable
fun ShareSheetContent() {
    Text("Share as text")
    Text("Share as PDF")
}
