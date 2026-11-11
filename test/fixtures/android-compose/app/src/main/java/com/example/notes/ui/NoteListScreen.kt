package com.example.notes.ui

import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import com.example.notes.R

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NoteListScreen(onOpen: (String) -> Unit, onCreate: () -> Unit) {
    Scaffold(
        topBar = { TopAppBar(title = { Text(stringResource(R.string.title_notes)) }) },
        floatingActionButton = {
            FloatingActionButton(onClick = onCreate) { Text(stringResource(R.string.action_new_note)) }
        },
    ) { padding ->
        LazyColumn {
            item { NoteRow(title = "Trip checklist", onClick = { onOpen("1") }) }
        }
    }
}

@Composable
private fun NoteRow(title: String, onClick: () -> Unit) {
    ListItem(headlineContent = { Text(title) })
}

@Preview
@Composable
fun NoteListScreenPreview() {
    NoteListScreen(onOpen = {}, onCreate = {})
}
