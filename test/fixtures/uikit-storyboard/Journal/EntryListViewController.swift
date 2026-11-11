import UIKit

class EntryListViewController: UITableViewController {
    @IBAction func compose(_ sender: Any) {
        let editor = ComposeViewController()
        present(editor, animated: true)
    }
}

class EntryViewController: UIViewController {}

class ComposeViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        title = "New entry"
    }
}
