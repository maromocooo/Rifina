import UIKit

class TaskDetailViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Task"
    }

    func confirmDelete() {
        let alert = UIAlertController(title: "Delete task?", message: nil, preferredStyle: .alert)
        present(alert, animated: true)
    }
}
