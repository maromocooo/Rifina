import { Component } from '@angular/core';
import { Router } from '@angular/router';
@Component({ selector: 'app-vehicle-detail', template: '<h1>Vehicle</h1>' })
export class VehicleDetailComponent {
  constructor(private router: Router) {}
  back() { this.router.navigate(['/']); }
}
