# Trees and Heaps

This reading is part of DSA101, Foundations of Data Structures. It is synthetic course material written for the LearnAssist AI demo.

## Binary search trees

A binary search tree (BST) keeps keys in sorted order. For every node, all keys in its left subtree are smaller than the node's key and all keys in its right subtree are larger. This is called the BST property. Searching starts at the root and moves left or right at each node, so a search takes time proportional to the height of the tree.

The height of a BST depends on the insertion order. Inserting keys in random order tends to produce a tree of height close to log n. Inserting keys that are already sorted produces a degenerate tree that is effectively a linked list, and search then takes O(n) time.

An in-order traversal of a BST visits the keys in ascending order, which is why BSTs support ordered queries such as finding the smallest key greater than x.

## Balanced search trees

Balanced search trees restructure themselves during inserts and deletes so that the height stays O(log n) no matter the insertion order.

An AVL tree requires that, at every node, the heights of the left and right subtrees differ by at most one. When an insert or delete breaks this rule, the tree restores it with one or two rotations. A rotation rearranges three nodes locally while preserving the BST property.

A red-black tree colors each node red or black and enforces coloring rules that guarantee the longest root-to-leaf path is at most twice as long as the shortest. Its height is at most 2 log2(n + 1). Red-black trees perform fewer rotations than AVL trees on updates, while AVL trees are more strictly balanced and therefore slightly faster for lookups.

## Binary heaps

A binary heap is a complete binary tree that satisfies the heap property. In a min-heap, every node's key is less than or equal to the keys of its children, so the minimum is always at the root. A max-heap reverses the comparison.

Because the tree is complete, a heap is stored compactly in an array with no pointers. Using 0-based indexing, the children of the node at index i are at indices 2i + 1 and 2i + 2, and its parent is at index (i - 1) // 2.

Inserting a key places it at the end of the array and then sifts it up, swapping with its parent while it is smaller than the parent. Removing the minimum moves the last element to the root and sifts it down. Both operations take O(log n) time. Reading the minimum without removing it takes O(1).

Building a heap from n unsorted keys can be done in O(n) time with bottom-up heapify, which sifts down every non-leaf node starting from the last one. This is faster than inserting the keys one at a time, which takes O(n log n).

## Priority queues

A priority queue returns elements in order of priority rather than insertion order. Binary heaps are the standard implementation. Python's heapq module implements a min-heap on top of an ordinary list, so the smallest item is always at index 0. To simulate a max-heap with heapq, a common trick is to push negated priorities.

Heaps are not sorted structures: apart from the root, the heap property says nothing about the order of siblings, so searching a heap for an arbitrary key takes O(n) time.
