"""Write the two sample PDFs from the page texts below, one PDF page per entry.

The PDFs are committed, so this only needs to run again if the text changes:
    python scripts/build_sample_pdfs.py
"""

from pathlib import Path

from fpdf import FPDF

ROOT = Path(__file__).resolve().parent.parent / "data" / "sample_courses"

GRAPH_PAGES = [
    ("Graph Algorithms, Part 1: Representing Graphs",
     "This handout is part of DSA101, Foundations of Data Structures. It is synthetic course material "
     "written for the LearnAssist AI demo.\n\n"
     "A graph consists of vertices and edges. Edges may be directed or undirected, and they may carry "
     "weights such as distances or costs. Two representations dominate in practice.\n\n"
     "An adjacency list stores, for every vertex, a list of its neighbors. It uses O(V + E) space, where "
     "V is the number of vertices and E is the number of edges, which makes it the right choice for "
     "sparse graphs such as road networks or social networks. Iterating over a vertex's neighbors is "
     "fast, but checking whether one specific edge exists requires scanning a list.\n\n"
     "An adjacency matrix is a V by V table in which entry (u, v) records whether there is an edge from "
     "u to v. It uses O(V^2) space regardless of the number of edges, so it suits dense graphs. Its "
     "advantage is that checking whether a specific edge exists takes O(1) time."),
    ("Graph Algorithms, Part 2: Traversal",
     "Breadth-first search (BFS) explores a graph level by level from a start vertex. It uses a FIFO "
     "queue: it visits every neighbor of the start vertex, then every unvisited neighbor of those, and "
     "so on. Because it reaches vertices in order of the number of edges from the start, BFS finds "
     "shortest paths in unweighted graphs. It runs in O(V + E) time with an adjacency list.\n\n"
     "Depth-first search (DFS) follows one path as deep as possible before backtracking. It uses a "
     "stack, either explicitly or through recursion, and also runs in O(V + E) time. DFS does not find "
     "shortest paths, but it is the basis for detecting cycles, finding connected components and "
     "computing a topological order of a directed acyclic graph.\n\n"
     "Both traversals must mark vertices as visited. Without that, a graph with a cycle would make the "
     "traversal loop forever."),
    ("Graph Algorithms, Part 3: Shortest Paths",
     "Dijkstra's algorithm finds shortest paths from a single source in a graph whose edge weights are "
     "all non-negative. It repeatedly removes the unvisited vertex with the smallest known distance "
     "from a priority queue and relaxes that vertex's outgoing edges. With a binary heap as the "
     "priority queue, it runs in O((V + E) log V) time.\n\n"
     "Dijkstra's algorithm can return wrong answers when some edge weights are negative, because it "
     "assumes a vertex's distance is final once the vertex is removed from the queue.\n\n"
     "The Bellman-Ford algorithm handles negative edge weights. It relaxes every edge V - 1 times, for "
     "O(VE) total time, which is slower than Dijkstra's algorithm. A further pass that still finds an "
     "edge to relax shows that the graph contains a negative cycle, in which case shortest paths are "
     "not defined."),
]

GRADIENT_PAGES = [
    ("Optimization Notes, Page 1: Gradient Descent",
     "These notes are part of ML201, Introduction to Machine Learning. They are synthetic course "
     "material written for the LearnAssist AI demo.\n\n"
     "Training a model means finding parameters that minimize a loss function. Gradient descent does "
     "this iteratively. At each step it computes the gradient of the loss with respect to the "
     "parameters and moves the parameters a small step in the opposite direction: w is replaced by "
     "w minus eta times the gradient, where eta is the learning rate.\n\n"
     "The learning rate controls the step size. If it is too large, the loss oscillates or diverges "
     "because each step overshoots the minimum. If it is too small, training converges very slowly. A "
     "learning rate schedule, which lowers the learning rate as training progresses, is a common "
     "compromise."),
    ("Optimization Notes, Page 2: Variants of Gradient Descent",
     "Batch gradient descent computes the gradient on the entire training set before every update. "
     "Stochastic gradient descent (SGD) updates after every single example, which is noisy but cheap "
     "per step. Mini-batch gradient descent, the usual choice in practice, computes each update on a "
     "small batch of examples; batch sizes between 32 and 256 are typical.\n\n"
     "Momentum keeps a running average of past gradients and moves in that averaged direction, which "
     "dampens oscillation and speeds progress along consistent directions.\n\n"
     "Adam combines momentum with a per-parameter adaptive learning rate based on a running average of "
     "squared gradients. Its common default hyperparameters are beta1 = 0.9 and beta2 = 0.999, with a "
     "learning rate of 0.001."),
]


def write_pdf(path: Path, pages: list[tuple[str, str]]) -> None:
    pdf = FPDF(format="Letter")
    pdf.set_margins(22, 22, 22)
    for title, body in pages:
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 15)
        pdf.multi_cell(0, 8, title)
        pdf.ln(4)
        pdf.set_font("Helvetica", size=11)
        pdf.multi_cell(0, 6, body)
    pdf.output(str(path))
    print(f"wrote {path.relative_to(ROOT.parent.parent)} ({len(pages)} pages)")


if __name__ == "__main__":
    write_pdf(ROOT / "DSA101" / "graph_algorithms.pdf", GRAPH_PAGES)
    write_pdf(ROOT / "ML201" / "gradient_descent_notes.pdf", GRADIENT_PAGES)
