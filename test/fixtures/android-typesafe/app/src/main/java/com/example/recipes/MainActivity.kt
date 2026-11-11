package com.example.recipes

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import kotlinx.serialization.Serializable

@Serializable object Home
@Serializable data class Recipe(val id: String)
@Serializable object Favorites

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { RecipesNavHost() }
    }
}

@Composable
fun RecipesNavHost() {
    val navController = rememberNavController()
    NavHost(navController, startDestination = Home) {
        composable<Home> {
            HomeScreen(onRecipe = { id -> navController.navigate(Recipe(id)) }, onFavorites = { navController.navigate(Favorites) })
        }
        composable<Recipe> { backStackEntry ->
            RecipeScreen()
        }
        composable<Favorites> { FavoritesScreen() }
    }
}

@Composable fun HomeScreen(onRecipe: (String) -> Unit, onFavorites: () -> Unit) { Text("Today") }
@Composable fun RecipeScreen() { Text("Recipe") }
@Composable fun FavoritesScreen() { Text("Favorites") }
