# Overfitting and Regularization

This reading is part of ML201, Introduction to Machine Learning. It is synthetic course material written for the LearnAssist AI demo.

## Overfitting

A model overfits when it learns patterns that are specific to its training data, including noise, and therefore performs worse on new data. The typical symptom is a training error that keeps falling while the validation error stops falling and starts to rise. Underfitting is the opposite problem: the model is too simple to capture the real pattern, and both training and validation error stay high.

The bias-variance trade-off describes this tension. Simple models have high bias and low variance; very flexible models have low bias and high variance. Regularization techniques reduce variance by limiting how flexible the model can become.

## L2 regularization

L2 regularization, used in ridge regression, adds the sum of the squared weights, multiplied by a strength parameter lambda, to the loss. It pushes all weights toward zero in proportion to their size, so large weights are penalized heavily. L2 rarely makes a weight exactly zero, so every feature usually stays in the model with a smaller influence.

## L1 regularization

L1 regularization, used in lasso regression, adds the sum of the absolute values of the weights to the loss. Unlike L2, L1 drives many weights to exactly zero, which produces sparse models. Because of this, L1 is often used for feature selection when there are many candidate features and only some of them are expected to matter.

Elastic net combines the L1 and L2 penalties.

## Choosing the regularization strength

The strength lambda is a hyperparameter. A lambda that is too small leaves the model free to overfit; a lambda that is too large forces the weights so close to zero that the model underfits. Lambda is chosen by comparing validation performance, often with cross-validation, never by looking at the test set.

## Early stopping

Early stopping regularizes iterative training such as gradient descent. The validation loss is measured after each epoch, and training stops when it has not improved for a set number of epochs, called the patience. The weights from the epoch with the best validation loss are kept.

## Dropout

Dropout is a regularization technique for neural networks. During training, each unit's activation is set to zero with probability p, a different random subset at every step, which prevents units from relying on specific other units. At inference time dropout is turned off and all units are used.
