# Hash Tables

This reading is part of DSA101, Foundations of Data Structures. It is synthetic course material written for the LearnAssist AI demo.

## How hashing works

A hash table stores key-value pairs in an array of slots called buckets. A hash function turns each key into an integer, and that integer modulo the number of buckets gives the bucket index where the pair is stored. Looking a key up repeats the same computation, so the table can jump straight to the right bucket instead of scanning every entry.

A good hash function has three properties. It is deterministic, so the same key always produces the same hash. It spreads keys evenly across the buckets, so no bucket receives far more keys than the others. And it is fast to compute, because it runs on every insert and every lookup.

## Collision resolution

A collision happens when two different keys map to the same bucket. Collisions cannot be avoided in general, because there are far more possible keys than buckets. Hash tables differ mainly in how they resolve collisions.

### Separate chaining

With separate chaining, every bucket holds a small list of all the pairs that hashed to it. Inserting appends to the list, and a lookup scans only the list in one bucket. Chaining is simple and degrades gracefully when the table becomes crowded, but following list pointers costs extra memory and has poor cache locality.

### Open addressing

With open addressing, all pairs live directly in the bucket array. When the target bucket is occupied, the table probes other buckets in a fixed order until it finds an empty one. Linear probing checks the next bucket, then the one after it, and so on. Linear probing is cache friendly but suffers from primary clustering: long runs of occupied buckets form and keep growing, which makes later probes longer. Quadratic probing and double hashing spread the probe sequence out to reduce clustering.

Deleting from an open-addressing table needs care. Simply emptying a bucket would break the probe chain for keys inserted after it, so implementations mark deleted buckets with a tombstone that lookups skip over but inserts may reuse.

## Load factor and resizing

The load factor is the number of stored keys divided by the number of buckets. As the load factor rises, collisions become more frequent and operations slow down. In this course's reference implementation, a chained hash table doubles its bucket array when the load factor exceeds 0.75, and an open-addressing table resizes when the load factor exceeds 0.5.

Resizing means allocating a larger array and rehashing every existing key into it, because each key's bucket index depends on the number of buckets. A single resize costs O(n) time, but because the array doubles, resizes are rare enough that insertion remains O(1) amortized.

## Running time

With a good hash function and a bounded load factor, insert, lookup and delete take O(1) time on average. In the worst case, when every key lands in the same bucket, each operation degrades to O(n). Hash tables also do not keep keys in sorted order, so a query such as "all keys between 10 and 20" requires scanning the whole table. When ordered queries matter, a balanced search tree is usually the better choice.

## Hash tables in Python

Python's built-in dict and set are hash tables. CPython's dict uses open addressing rather than separate chaining. Keys must be hashable, which is why lists cannot be dictionary keys while tuples of immutable values can.
