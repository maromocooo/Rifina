package com.example.shop

import android.content.Intent
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    fun openCheckout() {
        startActivity(Intent(this, CheckoutActivity::class.java))
    }
}
