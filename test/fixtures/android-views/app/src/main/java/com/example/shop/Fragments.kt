package com.example.shop

import androidx.fragment.app.Fragment
import com.google.android.material.bottomsheet.BottomSheetDialogFragment

class ProductListFragment : Fragment(R.layout.fragment_list)

class ProductDetailFragment : Fragment() {
    fun buy() { }
}

class FilterDialogFragment : BottomSheetDialogFragment() {
}
