package com.example.notes

import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.dialog
import androidx.navigation.compose.rememberNavController

@Composable
fun NotesTheme(content: @Composable () -> Unit) {
    MaterialTheme(content = content)
}

@Composable
fun NotesApp() {
    val navController = rememberNavController()
    Scaffold(
        bottomBar = {
            NavigationBar {
                NavigationBarItem(selected = true, onClick = { navController.navigate("notes") }, icon = {}, label = { Text("Notes") })
                NavigationBarItem(selected = false, onClick = { navController.navigate("search") }, icon = {}, label = { Text("Search") })
                NavigationBarItem(selected = false, onClick = { navController.navigate(Routes.SETTINGS) }, icon = {}, label = { Text("Settings") })
            }
        }
    ) { padding ->
        NavHost(navController = navController, startDestination = "notes") {
            composable("notes") {
                NoteListScreen(
                    onOpen = { id -> navController.navigate("note/$id") },
                    onCreate = { navController.navigate("editor") },
                )
            }
            composable("note/{id}") { entry ->
                NoteDetailScreen(
                    noteId = entry.arguments?.getString("id") ?: "",
                    onEdit = { navController.navigate("editor?id=$it") },
                    onDelete = { navController.navigate("confirm-delete") },
                )
            }
            composable(route = "editor?id={id}") { NoteEditorScreen(onDone = { navController.popBackStack() }) }
            composable("search") { SearchScreen() }
            composable(Routes.SETTINGS) { SettingsScreen() }
            dialog("confirm-delete") { ConfirmDeleteDialog(onConfirm = { navController.popBackStack() }) }
        }
    }
}

object Routes {
    const val SETTINGS = "settings"
}
