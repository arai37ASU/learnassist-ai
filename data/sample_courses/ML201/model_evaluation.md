# Evaluating Machine Learning Models

This reading is part of ML201, Introduction to Machine Learning. It is synthetic course material written for the LearnAssist AI demo.

## Train, validation and test sets

A model's performance on the data it was trained on says little about how it will perform on new data. The standard practice is to split the available data into three parts. The training set is used to fit the model's parameters. The validation set is used to compare models and tune hyperparameters. The test set is held back until the very end and used once, to estimate performance on unseen data. A common split in this course is 70 percent training, 15 percent validation and 15 percent test.

If the test set is used repeatedly to choose between models, it stops being an unbiased estimate, because the choices have been fitted to it.

## Cross-validation

When data is scarce, k-fold cross-validation makes better use of it. The data is divided into k folds of roughly equal size. The model is trained k times, each time holding out a different fold for validation and training on the rest, and the k validation scores are averaged. Values of k = 5 or k = 10 are typical. For classification with imbalanced classes, stratified k-fold keeps the class proportions the same in every fold.

## Classification metrics

Accuracy is the fraction of predictions that are correct. It can be badly misleading when classes are imbalanced: if 95 percent of emails are not spam, a model that always predicts "not spam" reaches 95 percent accuracy while catching no spam at all.

Precision is the fraction of positive predictions that are actually positive: TP / (TP + FP). Recall is the fraction of actual positives that the model finds: TP / (TP + FN). Here TP, FP and FN count true positives, false positives and false negatives. Precision matters when false alarms are costly; recall matters when missing a positive is costly, as in screening for a disease.

The F1 score is the harmonic mean of precision and recall, 2PR / (P + R). Because it is a harmonic mean, F1 is low whenever either precision or recall is low.

## ROC curves and AUC

A classifier that outputs scores can be turned into many classifiers by moving the decision threshold. The ROC curve plots the true positive rate against the false positive rate across all thresholds. The area under the curve (AUC) equals the probability that a randomly chosen positive example receives a higher score than a randomly chosen negative example. An AUC of 0.5 means the scores are no better than random guessing.

## Data leakage

Data leakage happens when information that would not be available at prediction time influences training. A frequent example is fitting a feature scaler or imputer on the full dataset before splitting it, which lets statistics from the test set leak into training. Fit every preprocessing step on the training data only, then apply it to the validation and test data. Leakage produces evaluation scores that look excellent and then collapse in production.
