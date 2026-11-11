import UIKit

final class TaskListViewController: UITableViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Tasks"
        navigationItem.rightBarButtonItem = UIBarButtonItem(barButtonSystemItem: .add, target: self, action: #selector(addTask))
    }

    @objc private func addTask() {
        let editor = TaskEditorViewController()
        present(UINavigationController(rootViewController: editor), animated: true)
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        navigationController?.pushViewController(TaskDetailViewController(), animated: true)
    }
}
