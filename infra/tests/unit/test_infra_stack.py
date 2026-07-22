# import aws_cdk as core


# example tests. To run these tests, uncomment this file along with the example
# resource in infra/infra_stack.py
# def test_sqs_queue_created():
# app = core.App()
# stack = InfraStack(app, "infra")
# template = assertions.Template.from_stack(stack)


#     template.has_resource_properties("AWS::SQS::Queue", {
#         "VisibilityTimeout": 300
#     })


def test_placeholder():
    assert True
